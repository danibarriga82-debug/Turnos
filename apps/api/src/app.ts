import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import { AppModule } from './app.module.js';
import { AUTH, type Auth } from './auth/auth.js';
import type { ApiConfig } from './config.js';
import type { Mailer } from './mail.js';
import { serveWeb } from './web.js';

/** Crea la aplicación sin arrancarla (la usan main.ts y las pruebas). */
export async function createApp(
  config: ApiConfig, options: { logger?: false; mailer?: Mailer } = {},
): Promise<NestExpressApplication> {
  const { mailer, ...nestOptions } = options;
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config, mailer), {
    ...nestOptions,
    // El lector de JSON se pone abajo, después de Better Auth y con más tamaño.
    bodyParser: false,
  });

  // Better Auth atiende /api/auth/* (alta, inicio y cierre de sesión...).
  // Se registra antes de que Nest añada su lector de JSON, porque Better Auth
  // necesita leer el cuerpo de la petición por sí mismo.
  const auth = app.get<Auth>(AUTH);
  const http = app.getHttpAdapter().getInstance();
  // Panel web (H2): la app en el navegador llama a la API desde otra dirección
  // (puerto 8081) y con su cookie de sesión. Solo desde las direcciones de
  // config.webOrigins; el resto de webs no pueden.
  const allowed = new Set(config.webOrigins);
  http.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowed.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        res.setHeader('Access-Control-Max-Age', '600');
        res.status(204).end();
        return;
      }
    }
    next();
  });
  http.all('/api/auth/*splat', toNodeHandler(auth));
  if (config.webDir) serveWeb(app, config.webDir);
  // Hasta 1 MB: las fotos de perfil y de la organización (U1, U2) van dentro, en base64.
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '1mb' });

  app.enableShutdownHooks();
  return app;
}
