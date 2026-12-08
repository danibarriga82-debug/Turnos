// Pruebas de la API contra un PostgreSQL real (el de pruebas de docker-compose.yml, puerto 5433, por defecto).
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
import type { Mail } from '../src/mail.js';

const ADMIN_URL = process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://postgres:postgres@localhost:5433/postgres';
const DB = `turnos_api_test_${process.pid}`;
const MIGRATIONS_DIR = fileURLToPath(new URL('../../../../packages/db/migrations', import.meta.url));
const PASSWORDS = { owner: 'owner-test', app: 'app-test', auth: 'auth-test' };
const ownerUrl = withCredentials(ADMIN_URL, OWNER_ROLE, PASSWORDS.owner, DB);

let app: NestExpressApplication;
/** Correos que la API habría enviado. */
const outbox: Mail[] = [];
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
  const json = res.headers.get('content-type')?.includes('application/json');
  return { status: res.status, body: text && json ? JSON.parse(text) : text || null, cookie };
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
  app = await createApp(config, { logger: false, mailer: { send: async (mail) => { outbox.push(mail); } } });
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

describe('Invitaciones (fase 1)', () => {
  // En este punto: Ana administra la organización A y su Grupo 1; Bruno es miembro de A sin grupo.
  let carmen = '';
  let groupId = '';
  let token = '';
  let requestId = '';

  before(async () => {
    carmen = await signUp('carmen@example.com', 'Carmen');
    groupId = (await call('GET', `/organizations/${orgA}/groups`, { cookie: ana })).body[0].id;
  });

  test('sin permiso de invitar no se obtiene el enlace', async () => {
    const group = await call('GET', `/groups/${groupId}`, { cookie: bruno });
    assert.deepEqual(group.body.permissions, {
      invite: false, revokeInvitation: false, resolveJoinRequests: false, grantInvite: false, viewMembers: false, configure: false,
    });
    assert.equal((await call('GET', `/groups/${groupId}/invitation`, { cookie: bruno })).status, 403);
  });

  test('el administrador obtiene el enlace del grupo, siempre el mismo mientras esté activo (I5)', async () => {
    const first = await call('GET', `/groups/${groupId}/invitation`, { cookie: ana });
    assert.equal(first.status, 200);
    token = first.body.token;
    assert.match(token, /^[A-Za-z0-9_-]{32}$/);
    assert.equal((await call('GET', `/groups/${groupId}/invitation`, { cookie: ana })).body.token, token);
  });

  test('quien abre el enlace ve el grupo y pide entrar, pero no entra todavía (I4)', async () => {
    const preview = await call('GET', `/invitations/${token}`, { cookie: carmen });
    assert.deepEqual(preview.body, { groupId, groupName: 'Grupo 1', organizationName: 'Organización A', alreadyMember: false, requestPending: false });
    const join = await call('POST', `/invitations/${token}/join`, { cookie: carmen });
    assert.equal(join.status, 201);
    requestId = join.body.requestId;
    assert.equal((await call('GET', `/invitations/${token}`, { cookie: carmen })).body.requestPending, true);
    assert.equal((await call('GET', `/groups/${groupId}`, { cookie: carmen })).status, 404);
  });

  test('el administrador ve quién pide entrar y lo aprueba; entra como trabajador (I2, I7)', async () => {
    const pending = await call('GET', `/groups/${groupId}/join-requests`, { cookie: ana });
    assert.deepEqual(pending.body.map((r: { name: string; email: string }) => [r.name, r.email]), [['Carmen', 'carmen@example.com']]);
    assert.equal((await call('POST', `/groups/${groupId}/join-requests/${requestId}/approve`, { cookie: bruno })).status, 403);
    assert.equal((await call('POST', `/groups/${groupId}/join-requests/${requestId}/approve`, { cookie: ana })).status, 200);
    const again = await call('POST', `/groups/${groupId}/join-requests/${requestId}/reject`, { cookie: ana });
    assert.equal(again.status, 409);
    assert.equal(again.body.message, 'La solicitud ya está resuelta');

    const group = await call('GET', `/groups/${groupId}`, { cookie: carmen });
    assert.equal(group.body.myRole, 'worker');
    assert.equal(group.body.permissions.invite, false);
    assert.equal((await call('POST', `/invitations/${token}/join`, { cookie: carmen })).body.message, 'Ya perteneces a este grupo');
  });

  test('con el permiso de invitar se comparte el enlace, pero no se desactiva ni se aprueba (I1, I6, I7, I8)', async () => {
    const members = await call('GET', `/groups/${groupId}/members`, { cookie: ana });
    const carmenId = members.body.find((m: { email: string }) => m.email === 'carmen@example.com').id;
    assert.equal((await call('PATCH', `/groups/${groupId}/members/${carmenId}`, { cookie: carmen, body: { canInvite: true } })).status, 403);
    const granted = await call('PATCH', `/groups/${groupId}/members/${carmenId}`, { cookie: ana, body: { canInvite: true } });
    assert.deepEqual(granted.body, { userId: carmenId, canInvite: true });

    assert.equal((await call('GET', `/groups/${groupId}/invitation`, { cookie: carmen })).body.token, token);
    assert.equal((await call('POST', `/groups/${groupId}/invitation/revoke`, { cookie: carmen })).status, 403);
    assert.equal((await call('GET', `/groups/${groupId}/join-requests`, { cookie: carmen })).status, 403);
    assert.equal((await call('PATCH', `/groups/${groupId}/members/${carmenId}`, { cookie: carmen, body: { canInvite: false } })).status, 403);
  });

  test('el administrador desactiva el enlace; el antiguo deja de valer y el siguiente es nuevo (I6)', async () => {
    assert.deepEqual((await call('POST', `/groups/${groupId}/invitation/revoke`, { cookie: ana })).body, { revoked: true });
    const old = await call('GET', `/invitations/${token}`, { cookie: bruno });
    assert.equal(old.status, 404);
    assert.equal(old.body.message, 'La invitación no existe o ya no está activa');
    const fresh = await call('GET', `/groups/${groupId}/invitation`, { cookie: carmen });
    assert.notEqual(fresh.body.token, token);
  });

  test('un código mal formado no existe', async () => {
    assert.equal((await call('GET', '/invitations/no-vale', { cookie: carmen })).status, 404);
    assert.equal((await call('GET', `/invitations/${'x'.repeat(30)}`)).status, 401, 'sin sesión no se consulta');
  });
});

describe('Lista de miembros (I9)', () => {
  // En este punto: Ana administra la organización (sin ser miembro del Grupo 1); Carmen es trabajadora del grupo; Bruno es de la organización pero no del grupo.
  let carmen = '';
  let groupId = '';

  before(async () => {
    carmen = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'carmen@example.com', password: 'contraseña-de-prueba' } })).cookie;
    groupId = (await call('GET', `/organizations/${orgA}/groups`, { cookie: ana })).body[0].id;
  });

  test('por defecto un trabajador ve quién está en el grupo, sin correos ni permisos', async () => {
    const group = await call('GET', `/groups/${groupId}`, { cookie: carmen });
    assert.deepEqual(group.body.settings, { membersVisibleToWorkers: true });
    assert.equal(group.body.permissions.viewMembers, true);
    const list = await call('GET', `/groups/${groupId}/members`, { cookie: carmen });
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.map((m: { name: string; role: string }) => [m.name, m.role]), [['Carmen', 'worker']], 'Ana administra la organización, no es miembro del grupo');
    assert.deepEqual(Object.keys(list.body[0]).sort(), ['id', 'name', 'role']);
  });

  test('quien no está en el grupo no la ve', async () => {
    assert.equal((await call('GET', `/groups/${groupId}/members`, { cookie: bruno })).status, 403);
  });

  test('un trabajador no puede ocultarla', async () => {
    const res = await call('PATCH', `/groups/${groupId}/settings`, { cookie: carmen, body: { membersVisibleToWorkers: false } });
    assert.equal(res.status, 403);
  });

  test('si el administrador la oculta, solo la ven los administradores; y puede volver a mostrarla', async () => {
    const hidden = await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { membersVisibleToWorkers: false } });
    assert.deepEqual(hidden.body, { membersVisibleToWorkers: false });
    const denied = await call('GET', `/groups/${groupId}/members`, { cookie: carmen });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.message, 'El administrador ha ocultado la lista de miembros');
    assert.equal((await call('GET', `/groups/${groupId}`, { cookie: carmen })).body.permissions.viewMembers, false);
    const forAdmin = await call('GET', `/groups/${groupId}/members`, { cookie: ana });
    assert.equal(forAdmin.status, 200);
    assert.ok(forAdmin.body.every((m: { email?: string }) => m.email), 'el administrador ve los correos');

    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { membersVisibleToWorkers: true } });
    assert.equal((await call('GET', `/groups/${groupId}/members`, { cookie: carmen })).status, 200);
  });

  test('un valor que no es sí o no se rechaza', async () => {
    const res = await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { membersVisibleToWorkers: 'quizá' } });
    assert.equal(res.status, 400);
  });
});

describe('Recuperar la contraseña (S4)', () => {
  const email = 'diego@example.com';
  let diego = '';
  const lastCode = () => {
    const mail = outbox.at(-1);
    assert.ok(mail, 'se ha enviado un correo');
    const code = mail.text.match(/(?<![0-9])([0-9]{6})(?![0-9])/)?.[1];
    assert.ok(code, 'el correo lleva un código de 6 cifras');
    return { to: mail.to, code };
  };
  const reset = (otp: string, password: string) =>
    call('POST', '/api/auth/email-otp/reset-password', { body: { email, otp, password } });
  const signIn = (password: string) => call('POST', '/api/auth/sign-in/email', { body: { email, password } });

  before(async () => {
    diego = await signUp(email, 'Diego');
  });

  test('pedir el código envía un correo con 6 cifras', async () => {
    const res = await call('POST', '/api/auth/email-otp/request-password-reset', { body: { email } });
    assert.equal(res.status, 200);
    assert.equal(lastCode().to, email);
  });

  test('con un correo que no existe responde igual, pero no envía nada (no revela quién tiene cuenta)', async () => {
    const before = outbox.length;
    const res = await call('POST', '/api/auth/email-otp/request-password-reset', { body: { email: 'nadie@example.com' } });
    assert.equal(res.status, 200);
    assert.equal(outbox.length, before);
  });

  test('con un código equivocado no cambia', async () => {
    const { code } = lastCode();
    const wrong = code === '000000' ? '111111' : '000000';
    assert.equal((await reset(wrong, 'contraseña-nueva-1')).status, 400);
    assert.equal((await signIn('contraseña-de-prueba')).status, 200);
  });

  test('con el código correcto cambia, y se cierran las sesiones abiertas', async () => {
    const { code } = lastCode();
    assert.equal((await reset(code, 'contraseña-nueva-1')).status, 200);
    assert.equal((await signIn('contraseña-de-prueba')).status, 401, 'la contraseña antigua ya no vale');
    assert.equal((await signIn('contraseña-nueva-1')).status, 200);
    assert.equal((await call('GET', '/me', { cookie: diego })).status, 401, 'la sesión de antes se ha cerrado');
  });

  test('cada código sirve una sola vez', async () => {
    const { code } = lastCode();
    assert.equal((await reset(code, 'contraseña-nueva-2')).status, 400);
  });

  test('la nueva contraseña cumple las mismas reglas (S2)', async () => {
    await call('POST', '/api/auth/email-otp/request-password-reset', { body: { email } });
    assert.equal((await reset(lastCode().code, 'corta')).status, 400);
  });

  test('no se puede iniciar sesión solo con un código', async () => {
    assert.equal((await call('POST', '/api/auth/email-otp/send-verification-otp', { body: { email, type: 'sign-in' } })).status, 404);
    assert.equal((await call('POST', '/api/auth/sign-in/email-otp', { body: { email, otp: '123456' } })).status, 404);
  });
});
