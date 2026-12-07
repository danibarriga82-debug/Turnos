// Pruebas de la API contra un PostgreSQL real (el de docker-compose.yml por defecto).
// Comprueban la autenticación con Better Auth y que cada petición solo ve
// los datos de las organizaciones de su usuario.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { after, before, describe, test } from 'node:test';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { APP_ROLE, AUTH_ROLE, OWNER_ROLE, bootstrap, dropDatabase } from '@turnos/db/bootstrap';
import { literal, sql, withCredentials } from '@turnos/db/client';
import { migrate } from '@turnos/db/migrate';
import { createApp } from '../src/app.js';
import type { ApiConfig } from '../src/config.js';
import { DbService } from '../src/db/db.service.js';

const ADMIN_URL = process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres';
const DB = `turnos_api_test_${process.pid}`;
const MIGRATIONS_DIR = fileURLToPath(new URL('../../../../packages/db/migrations', import.meta.url));
const PASSWORDS = { owner: 'owner-test', app: 'app-test', auth: 'auth-test' };
const ownerUrl = withCredentials(ADMIN_URL, OWNER_ROLE, PASSWORDS.owner, DB);

let app: NestExpressApplication;
let base = '';
const ORIGIN = 'http://localhost:3000';

/** Petición a la API. `cookie` = sesión de quien la hace. */
async function call(method: string, path: string, opts: { cookie?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { origin: ORIGIN };
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${base}${path}`, {
    method, headers, body: opts.body === undefined ? null : JSON.stringify(opts.body),
  });
  const text = await res.text();
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return { status: res.status, body: text ? JSON.parse(text) : null, cookie };
}

async function signUp(email: string, name: string): Promise<string> {
  const res = await call('POST', '/api/auth/sign-up/email', { body: { email, name, password: 'contraseña-de-prueba' } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.ok(res.cookie, 'el alta devuelve una cookie de sesión');
  return res.cookie;
}

let ana = '';   // crea la organización A
let bruno = ''; // no pertenece a A (luego entra como miembro sin administrar)
let orgA = '';

before(async () => {
  await bootstrap({ adminUrl: ADMIN_URL, database: DB, ownerPassword: PASSWORDS.owner, appPassword: PASSWORDS.app, authPassword: PASSWORDS.auth });
  await migrate(ownerUrl, MIGRATIONS_DIR);
  const config: ApiConfig = {
    port: 0,
    databaseAppUrl: withCredentials(ADMIN_URL, APP_ROLE, PASSWORDS.app, DB),
    databaseAuthUrl: withCredentials(ADMIN_URL, AUTH_ROLE, PASSWORDS.auth, DB),
    authSecret: randomBytes(32).toString('hex'),
    authBaseUrl: ORIGIN,
    trustedOrigins: ['turnos://'],
  };
  app = await createApp(config, { logger: false });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  base = base.replace('[::1]', '127.0.0.1');

  ana = await signUp('ana@example.com', 'Ana');
  bruno = await signUp('bruno@example.com', 'Bruno');
});

after(async () => {
  await app?.close();
  await dropDatabase(ADMIN_URL, DB);
});

describe('Autenticación', () => {
  test('la ruta de salud es pública', async () => {
    assert.deepEqual((await call('GET', '/health')).body, { status: 'ok' });
  });

  test('sin sesión, el resto de rutas responde 401', async () => {
    assert.equal((await call('GET', '/me')).status, 401);
    assert.equal((await call('GET', '/organizations')).status, 401);
    assert.equal((await call('GET', '/me', { cookie: 'better-auth.session_token=falsa' })).status, 401);
  });

  test('con sesión, /me devuelve a la persona', async () => {
    const me = await call('GET', '/me', { cookie: ana });
    assert.equal(me.status, 200);
    assert.equal(me.body.email, 'ana@example.com');
    assert.equal(me.body.name, 'Ana');
    assert.deepEqual(me.body.organizations, []);
  });

  test('las contraseñas se guardan con Argon2id', async () => {
    const rows = await sql(ownerUrl, `SELECT a.password FROM auth_accounts a JOIN users u ON u.id = a.user_id
                                      WHERE u.email = ${literal('ana@example.com')} AND a.provider_id = 'credential'`);
    assert.match(rows[0]?.[0] ?? '', /^\$argon2id\$/);
  });

  test('iniciar sesión exige la contraseña correcta', async () => {
    const wrong = await call('POST', '/api/auth/sign-in/email', { body: { email: 'ana@example.com', password: 'otra-contraseña' } });
    assert.equal(wrong.status, 401);
    const ok = await call('POST', '/api/auth/sign-in/email', { body: { email: 'ana@example.com', password: 'contraseña-de-prueba' } });
    assert.equal(ok.status, 200);
    assert.equal((await call('GET', '/me', { cookie: ok.cookie })).status, 200);
  });

  test('cerrar sesión invalida la sesión', async () => {
    const session = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'bruno@example.com', password: 'contraseña-de-prueba' } })).cookie;
    assert.equal((await call('POST', '/api/auth/sign-out', { cookie: session, body: {} })).status, 200);
    assert.equal((await call('GET', '/me', { cookie: session })).status, 401);
  });
});

describe('Aislamiento por organización', () => {
  test('quien crea una organización queda como su administrador (A3)', async () => {
    const created = await call('POST', '/organizations', { cookie: ana, body: { name: 'Organización A' } });
    assert.equal(created.status, 201);
    assert.equal(created.body.role, 'org_admin');
    orgA = created.body.id;
    assert.deepEqual((await call('GET', '/organizations', { cookie: ana })).body,
      [{ id: orgA, name: 'Organización A', role: 'org_admin' }]);
  });

  test('otra persona no ve la organización ni sus grupos', async () => {
    assert.deepEqual((await call('GET', '/organizations', { cookie: bruno })).body, []);
    assert.equal((await call('GET', `/organizations/${orgA}/groups`, { cookie: bruno })).status, 404);
    assert.equal((await call('POST', `/organizations/${orgA}/groups`, { cookie: bruno, body: { name: 'Intruso' } })).status, 404);
  });

  test('el administrador de organización crea y ve grupos', async () => {
    const group = await call('POST', `/organizations/${orgA}/groups`, { cookie: ana, body: { name: 'Grupo 1' } });
    assert.equal(group.status, 201);
    assert.equal(group.body.name, 'Grupo 1');
    assert.deepEqual((await call('GET', `/organizations/${orgA}/groups`, { cookie: ana })).body, [group.body]);
  });

  test('un miembro que no administra ve los grupos pero no los crea', async () => {
    await sql(ownerUrl, `INSERT INTO organization_memberships (organization_id, user_id, role)
                         SELECT ${literal(orgA)}, id, 'member' FROM users WHERE email = 'bruno@example.com'`);
    assert.equal((await call('GET', `/organizations/${orgA}/groups`, { cookie: bruno })).body.length, 1);
    assert.equal((await call('POST', `/organizations/${orgA}/groups`, { cookie: bruno, body: { name: 'Mío' } })).status, 403);
  });

  test('los nombres se validan', async () => {
    assert.equal((await call('POST', '/organizations', { cookie: ana, body: { name: '   ' } })).status, 400);
    assert.equal((await call('POST', '/organizations', { cookie: ana, body: { name: 'x'.repeat(121) } })).status, 400);
    assert.equal((await call('GET', '/organizations/no-es-un-uuid/groups', { cookie: ana })).status, 400);
  });

  test('ninguna consulta de la aplicación se ejecuta sin usuario', async () => {
    await assert.rejects(app.get(DbService).query('SELECT 1'), /fuera del contexto de un usuario/);
  });
});
