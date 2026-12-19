import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * Versión web (H2): en el servidor, la API sirve también la app exportada para
 * el navegador (WEB_DIR). Al estar en la misma dirección, la cookie de sesión
 * funciona en todos los navegadores (Safari bloquea las de otra dirección).
 *
 * Las pantallas (/group/..., /unirse...) no son archivos: a quien abre una
 * dirección en el navegador se le da index.html y la app muestra la pantalla.
 */
export function serveWeb(app: NestExpressApplication, dir: string): void {
  const index = join(dir, 'index.html');
  if (!existsSync(index)) throw new Error(`WEB_DIR no contiene la versión web: falta ${index}`);

  const http = app.getHttpAdapter().getInstance();
  http.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    // Los enlaces de invitación llevan el código en la dirección: no se pasa a otras webs.
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });
  app.useStaticAssets(dir, {
    index: false,
    // Los tipos de letra de los iconos salen en una carpeta «.pnpm».
    dotfiles: 'allow',
    setHeaders: (res, path) => {
      // Estos archivos llevan una huella en el nombre: si cambian, cambia el nombre.
      const hashed = /[\\/](_expo|assets)[\\/]/.test(path.slice(dir.length));
      res.setHeader('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
  http.use((req, res, next) => {
    const page = (req.method === 'GET' || req.method === 'HEAD')
      && String(req.headers.accept ?? '').includes('text/html')
      && !/^\/(api|calendar|health|_expo|assets)(\/|$)/.test(req.path);
    if (!page) return next();
    res.sendFile(index, { headers: { 'Cache-Control': 'no-cache' } });
  });
}
