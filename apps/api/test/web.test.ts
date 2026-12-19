import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createApp } from '../src/app.js';

const HTML = { accept: 'text/html,application/xhtml+xml' };
const font = '_expo/x/.pnpm/letra-abc.ttf';
let dir = '';
let base = '';
let app: NestExpressApplication;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'turnia-web-'));
  mkdirSync(join(dir, '_expo/x/.pnpm'), { recursive: true });
  writeFileSync(join(dir, 'index.html'), '<title>Turnia</title>');
  writeFileSync(join(dir, font), 'letra');
  // Sin base de datos: aquí solo se prueban los archivos y las rutas públicas.
  app = await createApp({
    port: 0, databaseAppUrl: 'postgres://x@127.0.0.1:1/x', databaseAuthUrl: 'postgres://x@127.0.0.1:1/x',
    authSecret: 'x'.repeat(40), authBaseUrl: 'http://localhost:3000', trustedOrigins: [], webOrigins: [],
    pushEnabled: false, mailDisabled: true, webDir: dir,
  }, { logger: false });
  await app.listen(0, '127.0.0.1');
  base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
});

after(async () => {
  await app?.close();
  rmSync(dir, { recursive: true, force: true });
});

test('abrir una pantalla en el navegador da la app; las llamadas a la API siguen igual', async () => {
  for (const path of ['/', '/unirse?codigo=abc', '/group/1/cuadrante']) {
    const res = await fetch(base + path, { headers: HTML });
    assert.equal(res.status, 200, path);
    assert.match(await res.text(), /Turnia/);
    assert.equal(res.headers.get('cache-control'), 'no-cache');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
  }
  assert.deepEqual(await (await fetch(`${base}/health`, { headers: HTML })).json(), { status: 'ok' });
  // Sin pedir una página, una ruta que no existe la contesta la API y no la app.
  const missing = await fetch(`${base}/no-existe`);
  assert.equal(missing.status, 404);
  assert.match(missing.headers.get('content-type') ?? '', /json/);
});

test('los archivos se guardan en el navegador, y los que faltan dan 404', async () => {
  const res = await fetch(`${base}/${font}`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control') ?? '', /immutable/);
  assert.equal((await fetch(`${base}/_expo/no-existe.js`, { headers: HTML })).status, 404);
  assert.equal((await fetch(`${base}/..%2f..%2fpackage.json`)).status, 404);
});
