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
import { PushService, type PushMessage } from '../src/push.js';
import { madridToUtc } from '../src/calendar.js';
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
/** Dirección del panel web en las pruebas (H2). */
const WEB = 'http://localhost:8081';

before(async () => {
  await bootstrap({ adminUrl: ADMIN_URL, database: DB, ownerPassword: PASSWORDS.owner, appPassword: PASSWORDS.app, authPassword: PASSWORDS.auth });
  await migrate(ownerUrl, MIGRATIONS_DIR);
  const config: ApiConfig = {
    port: 0,
    databaseAppUrl: withCredentials(ADMIN_URL, APP_ROLE, PASSWORDS.app, DB),
    databaseAuthUrl: withCredentials(ADMIN_URL, AUTH_ROLE, PASSWORDS.auth, DB),
    authSecret: randomBytes(32).toString('hex'),
    authBaseUrl: ORIGIN,
    trustedOrigins: ['turnos://', WEB],
    webOrigins: [WEB],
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

  test('el panel web puede llamar a la API con su sesión; otras webs no (H2)', async () => {
    const preflight = await fetch(`${base}/me`, { method: 'OPTIONS', headers: { Origin: WEB, 'Access-Control-Request-Method': 'GET' } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), WEB);
    assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
    const health = await fetch(`${base}/health`, { headers: { Origin: WEB } });
    assert.equal(health.headers.get('access-control-allow-origin'), WEB);
    const other = await fetch(`${base}/health`, { headers: { Origin: 'http://otra-web.example' } });
    assert.equal(other.headers.get('access-control-allow-origin'), null);
    // Iniciar sesión desde el panel web (Better Auth comprueba el origen).
    const signIn = await fetch(`${base}/api/auth/sign-in/email`, {
      method: 'POST', headers: { Origin: WEB, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ana@example.com', password: 'contraseña-de-prueba' }),
    });
    assert.equal(signIn.status, 200);
    assert.equal(signIn.headers.get('access-control-allow-origin'), WEB);
    const evil = await fetch(`${base}/api/auth/sign-in/email`, {
      method: 'POST', headers: { Origin: 'http://otra-web.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ana@example.com', password: 'contraseña-de-prueba' }),
    });
    assert.equal(evil.status, 403);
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
      [{ id: orgA, name: 'Organización A', role: 'org_admin', photo: null }]);
  });

  test('otra persona no ve la organización ni sus grupos', async () => {
    assert.deepEqual((await call('GET', '/organizations', { cookie: bruno })).body, []);
    assert.equal((await call('GET', `/organizations/${orgA}/groups`, { cookie: bruno })).status, 404);
    assert.equal((await call('POST', `/organizations/${orgA}/groups`, { cookie: bruno, body: { name: 'Intruso', iWork: false } })).status, 404);
  });

  test('el administrador de organización crea y ve grupos', async () => {
    const group = await call('POST', `/organizations/${orgA}/groups`, { cookie: ana, body: { name: 'Grupo 1', iWork: false } });
    assert.equal(group.status, 201);
    assert.equal(group.body.name, 'Grupo 1');
    assert.deepEqual((await call('GET', `/organizations/${orgA}/groups`, { cookie: ana })).body, [group.body]);
  });

  test('un miembro que no administra ve los grupos pero no los crea', async () => {
    await sql(ownerUrl, `INSERT INTO organization_memberships (organization_id, user_id, role)
                         SELECT ${literal(orgA)}, id, 'member' FROM users WHERE email = 'bruno@example.com'`);
    assert.equal((await call('GET', `/organizations/${orgA}/groups`, { cookie: bruno })).body.length, 1);
    assert.equal((await call('POST', `/organizations/${orgA}/groups`, { cookie: bruno, body: { name: 'Mío', iWork: false } })).status, 403);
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
      invite: false, revokeInvitation: false, resolveJoinRequests: false, grantInvite: false, viewMembers: false, configure: false, delete: false, createRequest: false, resolveRequests: false,
      editRoster: false, viewCollectiveRoster: false,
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
    assert.deepEqual(group.body.settings, { membersVisibleToWorkers: true, collectiveRosterVisible: true, absenceReasonVisible: false, shiftAndAbsenceSameDay: false, rosterMode: 'individual',
      holidaysVisible: false, holidayRegion: null, restCheck: false, minRestHours: 12, maxWeekHours: 40 });
    assert.equal(group.body.permissions.viewMembers, true);
    const list = await call('GET', `/groups/${groupId}/members`, { cookie: carmen });
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.map((m: { name: string; role: string }) => [m.name, m.role]), [['Carmen', 'worker']], 'Ana administra la organización, no es miembro del grupo');
    assert.deepEqual(Object.keys(list.body[0]).sort(), ['id', 'name', 'organizationAdmin', 'role']);
    assert.equal(list.body[0].organizationAdmin, false);
    assert.equal(group.body.myOrganizationAdmin, false);
    assert.equal((await call('GET', `/groups/${groupId}`, { cookie: ana })).body.myOrganizationAdmin, true);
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
    assert.equal(hidden.body.membersVisibleToWorkers, false);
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

describe('Tipos de turno y ausencia (B1, T1, T2)', () => {
  // En este punto: Ana administra la organización A; Carmen es trabajadora del Grupo 1; Bruno es de A pero no del grupo.
  let carmen = '';
  let groupId = '';
  const path = () => `/groups/${groupId}/shift-types`;
  type Type = { id: string; kind: string; name: string; startsAt: string | null; endsAt: string | null; isHealth: boolean; fixed: boolean; archived: boolean };

  before(async () => {
    carmen = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'carmen@example.com', password: 'contraseña-de-prueba' } })).cookie;
    groupId = (await call('GET', `/organizations/${orgA}/groups`, { cookie: ana })).body[0].id;
  });

  test('un miembro del grupo ve los tipos iniciales, en orden: turnos y luego ausencias', async () => {
    const res = await call('GET', path(), { cookie: carmen });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.map((t: Type) => t.name),
      ['Mañana', 'Tarde', 'Noche', 'Libre', 'Saliente', 'Vacaciones', 'Asuntos propios', 'Baja médica']);
    const sick = res.body.find((t: Type) => t.name === 'Baja médica');
    assert.deepEqual([sick.kind, sick.isHealth, sick.fixed], ['absence', true, true]);
  });

  test('quien no es del grupo no los ve', async () => {
    assert.equal((await call('GET', path(), { cookie: bruno })).status, 403);
  });

  test('un trabajador no puede crear tipos', async () => {
    const res = await call('POST', path(), { cookie: carmen, body: { kind: 'shift', name: 'Partido', color: '#123456' } });
    assert.equal(res.status, 403);
  });

  test('el administrador crea un turno con horas que acaba al día siguiente', async () => {
    const res = await call('POST', path(), { cookie: ana, body: { kind: 'shift', name: 'Noche larga', color: '#3949AB', startsAt: '22:00', endsAt: '07:00' } });
    assert.equal(res.status, 201);
    assert.equal(res.body.color, '#3949ab');
    assert.deepEqual([res.body.startsAt, res.body.endsAt], ['22:00', '07:00']);
  });

  test('valida las horas, el nombre repetido y las ausencias', async () => {
    const onlyStart = await call('POST', path(), { cookie: ana, body: { kind: 'shift', name: 'X', color: '#123456', startsAt: '08:00' } });
    assert.equal(onlyStart.status, 400);
    const absenceHours = await call('POST', path(), { cookie: ana, body: { kind: 'absence', name: 'Curso', color: '#123456', startsAt: '08:00', endsAt: '15:00' } });
    assert.equal(absenceHours.status, 400);
    const repeated = await call('POST', path(), { cookie: ana, body: { kind: 'shift', name: 'mañana', color: '#123456' } });
    assert.equal(repeated.status, 409);
    assert.equal(repeated.body.message, 'Ya hay un turno o una ausencia con ese nombre en el grupo');
  });

  test('se cambian las horas y se retira un turno; los retirados solo los ve el administrador', async () => {
    const list = (await call('GET', path(), { cookie: ana })).body as Type[];
    const morning = list.find((t) => t.name === 'Mañana')!;
    const changed = await call('PATCH', `${path()}/${morning.id}`, { cookie: ana, body: { startsAt: '07:00', endsAt: '15:00' } });
    assert.deepEqual([changed.body.startsAt, changed.body.endsAt], ['07:00', '15:00']);
    const cleared = await call('PATCH', `${path()}/${morning.id}`, { cookie: ana, body: { startsAt: null, endsAt: null } });
    assert.deepEqual([cleared.body.startsAt, cleared.body.endsAt], [null, null]);

    const afternoon = list.find((t) => t.name === 'Tarde')!;
    assert.equal((await call('PATCH', `${path()}/${afternoon.id}`, { cookie: ana, body: { archived: true } })).body.archived, true);
    assert.ok(!(await call('GET', path(), { cookie: carmen })).body.some((t: Type) => t.name === 'Tarde'));
    assert.ok((await call('GET', path(), { cookie: ana })).body.some((t: Type) => t.name === 'Tarde' && t.archived));
    assert.equal((await call('PATCH', `${path()}/${afternoon.id}`, { cookie: ana, body: { archived: false } })).body.archived, false);
  });

  test('las ausencias fijas se modifican pero no se retiran, y la baja médica sigue siendo de salud (T2, F1)', async () => {
    const list = (await call('GET', path(), { cookie: ana })).body as Type[];
    const free = list.find((t) => t.name === 'Libre')!;
    const sick = list.find((t) => t.name === 'Baja médica')!;
    assert.equal((await call('PATCH', `${path()}/${free.id}`, { cookie: ana, body: { color: '#757575' } })).status, 200);
    const archive = await call('PATCH', `${path()}/${free.id}`, { cookie: ana, body: { archived: true } });
    assert.equal(archive.status, 400);
    assert.equal(archive.body.message, 'Las ausencias de la lista fija no se pueden retirar');
    const notHealth = await call('PATCH', `${path()}/${sick.id}`, { cookie: ana, body: { isHealth: false } });
    assert.equal(notHealth.body.message, 'La baja médica es siempre una ausencia de salud');
  });

  test('un tipo de otro grupo no se encuentra', async () => {
    const res = await call('PATCH', `${path()}/00000000-0000-4000-8000-000000000000`, { cookie: ana, body: { color: '#000000' } });
    assert.equal(res.status, 404);
  });
});

describe('Cuadrante (C1 a C5, F1)', () => {
  // Carmen y Bruno: trabajadores del Grupo 1 (Bruno entra ahora). Ana administra la organización.
  let carmen = '';
  let groupId = '';
  let carmenId = '';
  let brunoId = '';
  const types: Record<string, string> = {};
  const setDay = (cookie: string, userId: string, day: string, names: string[]) =>
    call('PUT', `/groups/${groupId}/roster/${userId}/${day}`, { cookie, body: { shiftTypeIds: names.map((n) => types[n]) } });
  const month = (cookie: string) => call('GET', `/groups/${groupId}/roster?month=2027-03`, { cookie });
  /** «Nombre día tipo» de cada asignación del mes, para comparar fácilmente. */
  const seen = async (cookie: string) => {
    const res = await month(cookie);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const name = (id: string) => res.body.members.find((m: { id: string }) => m.id === id)?.name;
    const type = (id: string) => Object.keys(types).find((k) => types[k] === id);
    return res.body.assignments.map((a: { userId: string; day: string; shiftTypeId: string }) => `${name(a.userId)} ${a.day} ${type(a.shiftTypeId)}`).sort();
  };

  before(async () => {
    carmen = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'carmen@example.com', password: 'contraseña-de-prueba' } })).cookie;
    groupId = (await call('GET', `/organizations/${orgA}/groups`, { cookie: ana })).body[0].id;
    await sql(ownerUrl, `INSERT INTO group_memberships (group_id, organization_id, user_id, role, access_mode)
                         SELECT ${literal(groupId)}, ${literal(orgA)}, id, 'worker', 'requests' FROM users WHERE email = 'bruno@example.com'`);
    const members = (await call('GET', `/groups/${groupId}/members`, { cookie: ana })).body as { id: string; email: string }[];
    carmenId = members.find((m) => m.email === 'carmen@example.com')!.id;
    brunoId = members.find((m) => m.email === 'bruno@example.com')!.id;
    for (const t of (await call('GET', `/groups/${groupId}/shift-types`, { cookie: ana })).body as { id: string; name: string; archived: boolean }[]) {
      if (!t.archived) types[t.name] = t.id;
    }
  });

  test('el administrador pone turnos y ausencias; un trabajador no', async () => {
    const res = await setDay(ana, carmenId, '2027-03-01', ['Mañana']);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.map((a: { shiftTypeId: string }) => a.shiftTypeId), [types['Mañana']]);
    assert.equal((await setDay(ana, carmenId, '2027-03-02', ['Baja médica'])).status, 200);
    assert.equal((await setDay(ana, brunoId, '2027-03-01', ['Noche'])).status, 200);
    assert.equal((await setDay(carmen, brunoId, '2027-03-03', ['Mañana'])).status, 403);
  });

  test('cambiar un día sustituye lo que había, y vaciarlo lo deja Libre (C2)', async () => {
    await setDay(ana, carmenId, '2027-03-05', ['Mañana']);
    const changed = await setDay(ana, carmenId, '2027-03-05', ['Noche']);
    assert.deepEqual(changed.body.map((a: { shiftTypeId: string }) => a.shiftTypeId), [types['Noche']]);
    assert.deepEqual((await setDay(ana, carmenId, '2027-03-05', [])).body, []);
  });

  test('turno y ausencia el mismo día solo si el grupo lo activa; nunca dos turnos (C4)', async () => {
    const mixed = await setDay(ana, brunoId, '2027-03-04', ['Mañana', 'Asuntos propios']);
    assert.equal(mixed.status, 400);
    assert.equal(mixed.body.message, 'En este grupo un día no puede tener a la vez un turno y una ausencia');
    assert.equal((await setDay(ana, brunoId, '2027-03-04', ['Mañana', 'Noche'])).status, 409);

    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { shiftAndAbsenceSameDay: true } });
    assert.equal((await setDay(ana, brunoId, '2027-03-04', ['Mañana', 'Asuntos propios'])).body.length, 2);
    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { shiftAndAbsenceSameDay: false } });
  });

  test('si falla, el día queda como estaba', async () => {
    await setDay(ana, carmenId, '2027-03-06', ['Tarde']);
    assert.equal((await setDay(ana, carmenId, '2027-03-06', ['Mañana', 'Libre'])).status, 400);
    assert.ok((await seen(carmen)).includes('Carmen 2027-03-06 Tarde'));
  });

  test('cada uno ve lo suyo con el motivo y a los compañeros con «Libre» (F1); el administrador lo ve todo', async () => {
    const carmenSees = await seen(carmen);
    assert.ok(carmenSees.includes('Carmen 2027-03-02 Baja médica'));
    assert.ok(carmenSees.includes('Bruno 2027-03-04 Libre'), 'los asuntos propios de Bruno salen como Libre');
    const brunoSees = await seen(bruno);
    assert.ok(brunoSees.includes('Carmen 2027-03-02 Libre'));
    assert.ok(brunoSees.includes('Bruno 2027-03-04 Asuntos propios'));
    assert.ok((await seen(ana)).includes('Carmen 2027-03-02 Baja médica'));
    assert.equal((await month(carmen)).body.members[0].name, 'Carmen', 'cada uno sale el primero');
  });

  test('con el motivo visible, los compañeros lo ven salvo en ausencias de salud (F1)', async () => {
    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { absenceReasonVisible: true } });
    const carmenSees = await seen(carmen);
    assert.ok(carmenSees.includes('Bruno 2027-03-04 Asuntos propios'));
    assert.ok((await seen(bruno)).includes('Carmen 2027-03-02 Libre'));
    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { absenceReasonVisible: false } });
  });

  test('si el administrador oculta el cuadrante colectivo, cada uno solo se ve a sí mismo (C5)', async () => {
    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { collectiveRosterVisible: false } });
    const res = await month(carmen);
    assert.deepEqual(res.body.members.map((m: { name: string }) => m.name), ['Carmen']);
    assert.ok(res.body.assignments.every((a: { userId: string }) => a.userId === carmenId));
    assert.equal((await call('GET', `/groups/${groupId}`, { cookie: carmen })).body.permissions.viewCollectiveRoster, false);
    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { collectiveRosterVisible: true } });
  });

  test('se puede pedir una semana o un año entero (V1)', async () => {
    const week = await call('GET', `/groups/${groupId}/roster?from=2027-03-01&to=2027-03-07`, { cookie: ana });
    assert.equal(week.status, 200);
    assert.deepEqual([week.body.from, week.body.to], ['2027-03-01', '2027-03-07']);
    assert.ok(week.body.assignments.every((x: { day: string }) => x.day >= '2027-03-01' && x.day <= '2027-03-07'));
    const year = await call('GET', `/groups/${groupId}/roster?from=2027-01-01&to=2027-12-31`, { cookie: carmen });
    assert.equal(year.status, 200);
    assert.ok(year.body.assignments.length >= 3);
    const month = await call('GET', `/groups/${groupId}/roster?month=2027-02`, { cookie: ana });
    assert.deepEqual([month.body.from, month.body.to], ['2027-02-01', '2027-02-28']);
  });

  test('valida el periodo', async () => {
    for (const q of ['from=2027-03-07&to=2027-03-01', 'from=2027-01-01&to=2028-12-31', 'from=2027-02-30&to=2027-03-01', 'from=2027-03-01']) {
      assert.equal((await call('GET', `/groups/${groupId}/roster?${q}`, { cookie: ana })).status, 400, q);
    }
  });

  test('valida el mes y el día', async () => {
    assert.equal((await call('GET', `/groups/${groupId}/roster?month=2027-13`, { cookie: ana })).status, 400);
    assert.equal((await setDay(ana, carmenId, '2027-02-30', ['Mañana'])).status, 400);
  });

  test('un turno partido guarda sus dos tramos (C1)', async () => {
    const res = await call('POST', `/groups/${groupId}/shift-types`, {
      cookie: ana, body: { kind: 'shift', name: 'Partido', color: '#123456', startsAt: '08:00', endsAt: '12:00', startsAt2: '15:00', endsAt2: '19:00' },
    });
    assert.equal(res.status, 201);
    assert.deepEqual([res.body.startsAt, res.body.endsAt, res.body.startsAt2, res.body.endsAt2], ['08:00', '12:00', '15:00', '19:00']);
    const onlyHours = await call('PATCH', `/groups/${groupId}/shift-types/${res.body.id}`, { cookie: ana, body: { startsAt: '09:00', endsAt: '13:00' } });
    assert.deepEqual([onlyHours.body.startsAt2, onlyHours.body.endsAt2], [null, null], 'mandar las horas sin segundo tramo lo quita');
    const noFirst = await call('POST', `/groups/${groupId}/shift-types`, {
      cookie: ana, body: { kind: 'shift', name: 'Raro', color: '#123456', startsAt2: '15:00', endsAt2: '19:00' },
    });
    assert.equal(noFirst.status, 400);
  });
});

describe('Organizar el cuadrante sin empleados (O1 a O5)', () => {
  // Ana crea un grupo vacío y lo prepara; luego entra Carmen.
  let groupId = '';
  let carmen = '';
  let carmenId = '';
  const types: Record<string, string> = {};
  const roster = (cookie: string) => call('GET', `/groups/${groupId}/roster?from=2027-06-01&to=2027-06-30`, { cookie });

  before(async () => {
    carmen = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'carmen@example.com', password: 'contraseña-de-prueba' } })).cookie;
    groupId = (await call('POST', `/organizations/${orgA}/groups`, { cookie: ana, body: { name: 'Grupo nuevo', iWork: false } })).body.id;
    for (const t of (await call('GET', `/groups/${groupId}/shift-types`, { cookie: ana })).body as { id: string; name: string }[]) types[t.name] = t.id;
    carmenId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'carmen@example.com'`))[0]![0]!;
  });

  test('sin miembros, el administrador pone el turno del grupo y crea ficticios', async () => {
    assert.equal((await call('PUT', `/groups/${groupId}/roster/plan/2027-06-01`, { cookie: ana, body: { shiftTypeIds: [types['Mañana']] } })).status, 200);
    const ph = await call('POST', `/groups/${groupId}/roster/placeholders`, { cookie: ana, body: { name: 'Empleado 1' } });
    assert.equal(ph.status, 201);
    const day = await call('PUT', `/groups/${groupId}/roster/placeholders/${ph.body.id}/2027-06-20`, { cookie: ana, body: { shiftTypeIds: [types['Noche']] } });
    assert.deepEqual(day.body.map((a: { source: string }) => a.source), ['placeholder']);
    const res = await roster(ana);
    assert.deepEqual(res.body.placeholders, [{ id: ph.body.id, name: 'Empleado 1', archived: false }]);
    assert.deepEqual(res.body.assignments.map((a: { source: string; day: string }) => `${a.source} ${a.day}`).sort(),
      ['placeholder 2027-06-20', 'plan 2027-06-01']);
  });

  test('en «mismo turno para todos» quien entra recibe el turno del grupo, pero no ve ficticios (O2, O5)', async () => {
    const mode = await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { rosterMode: 'shared' } });
    assert.equal(mode.body.rosterMode, 'shared');
    await sql(ownerUrl, `INSERT INTO group_memberships (group_id, organization_id, user_id, role, access_mode)
                         VALUES (${literal(groupId)}, ${literal(orgA)}, ${literal(carmenId)}, 'worker', 'requests')`);
    const res = await roster(carmen);
    assert.deepEqual(res.body.placeholders, []);
    assert.deepEqual(res.body.assignments.map((a: { source: string; userId: string }) => [a.source, a.userId]), [['group', carmenId]]);
  });

  test('Carmen sustituye al ficticio desde una fecha y hereda sus días (O4)', async () => {
    const ph = (await roster(ana)).body.placeholders[0];
    assert.equal((await call('POST', `/groups/${groupId}/roster/placeholders/${ph.id}/replace`, { cookie: carmen, body: { userId: carmenId, from: '2027-06-10' } })).status, 403);
    const res = await call('POST', `/groups/${groupId}/roster/placeholders/${ph.id}/replace`, { cookie: ana, body: { userId: carmenId, from: '2027-06-10' } });
    assert.deepEqual(res.body, { moved: 1 });
    const after = (await roster(carmen)).body.assignments.map((a: { source: string; day: string }) => `${a.source} ${a.day}`).sort();
    assert.deepEqual(after, ['group 2027-06-01', 'personal 2027-06-20']);
    const again = await call('POST', `/groups/${groupId}/roster/placeholders/${ph.id}/replace`, { cookie: ana, body: { userId: carmenId, from: '2027-06-10' } });
    assert.equal(again.status, 409);
  });

  test('se renombra y se retira un ficticio', async () => {
    const ph = (await call('POST', `/groups/${groupId}/roster/placeholders`, { cookie: ana, body: { name: 'Temporal' } })).body;
    assert.equal((await call('PATCH', `/groups/${groupId}/roster/placeholders/${ph.id}`, { cookie: ana, body: { name: 'Refuerzo verano' } })).body.name, 'Refuerzo verano');
    assert.equal((await call('PATCH', `/groups/${groupId}/roster/placeholders/${ph.id}`, { cookie: ana, body: { archived: true } })).body.archived, true);
    assert.ok(!(await roster(ana)).body.placeholders.some((p: { id: string }) => p.id === ph.id), 'retirado y sin días: ya no sale');
  });
});

describe('Ciclos (P1 a P4)', () => {
  // «Grupo nuevo» (del bloque anterior): Ana lo administra y Carmen es miembro.
  let groupId = '';
  let carmen = '';
  let carmenId = '';
  let patternId = '';
  const types: Record<string, string> = {};
  const body = (from: string, to: string, keepManual = true) =>
    ({ target: { kind: 'user', id: carmenId }, from, to, keepManual });

  before(async () => {
    carmen = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'carmen@example.com', password: 'contraseña-de-prueba' } })).cookie;
    groupId = ((await call('GET', `/organizations/${orgA}/groups`, { cookie: ana })).body as { id: string; name: string }[])
      .find((g) => g.name === 'Grupo nuevo')!.id;
    for (const t of (await call('GET', `/groups/${groupId}/shift-types`, { cookie: ana })).body as { id: string; name: string }[]) types[t.name] = t.id;
    carmenId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'carmen@example.com'`))[0]![0]!;
    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { rosterMode: 'individual' } });
  });

  test('el administrador guarda un ciclo con nombre; un trabajador no (P4)', async () => {
    const steps = ['Mañana', 'Tarde', 'Libre'].map((n) => types[n]);
    assert.equal((await call('POST', `/groups/${groupId}/patterns`, { cookie: carmen, body: { name: '3x', steps } })).status, 403);
    const res = await call('POST', `/groups/${groupId}/patterns`, { cookie: ana, body: { name: 'M-T-L', steps } });
    assert.equal(res.status, 201);
    patternId = res.body.id;
    assert.deepEqual((await call('GET', `/groups/${groupId}/patterns`, { cookie: ana })).body.map((p: { name: string }) => p.name), ['M-T-L']);
    assert.equal((await call('POST', `/groups/${groupId}/patterns`, { cookie: ana, body: { name: 'm-t-l', steps } })).status, 409);
  });

  test('se aplica a una persona y repite en bucle (P1, P3)', async () => {
    const res = await call('POST', `/groups/${groupId}/patterns/${patternId}/apply`, { cookie: ana, body: body('2027-08-01', '2027-08-07') });
    assert.deepEqual(res.body, { filled: 7 });
    const week = await call('GET', `/groups/${groupId}/roster?from=2027-08-01&to=2027-08-07`, { cookie: carmen });
    const names = Object.fromEntries(Object.entries(types).map(([k, v]) => [v, k]));
    assert.deepEqual(week.body.assignments.map((a: { shiftTypeId: string }) => names[a.shiftTypeId]),
      ['Mañana', 'Tarde', 'Libre', 'Mañana', 'Tarde', 'Libre', 'Mañana']);
  });

  test('avisa de los días cambiados a mano y deja respetarlos o sustituirlos (P2)', async () => {
    await call('PUT', `/groups/${groupId}/roster/${carmenId}/2027-08-02`, { cookie: ana, body: { shiftTypeIds: [types['Vacaciones']] } });
    const preview = await call('POST', `/groups/${groupId}/patterns/${patternId}/preview`, { cookie: ana, body: body('2027-08-01', '2027-08-07') });
    assert.deepEqual(preview.body, { conflicts: 1 });
    assert.deepEqual((await call('POST', `/groups/${groupId}/patterns/${patternId}/apply`, { cookie: ana, body: body('2027-08-01', '2027-08-07', true) })).body, { filled: 6 });
    assert.deepEqual((await call('POST', `/groups/${groupId}/patterns/${patternId}/apply`, { cookie: ana, body: body('2027-08-01', '2027-08-07', false) })).body, { filled: 7 });
  });

  test('se aplica al «Turno del grupo» y valida el destino', async () => {
    const plan = await call('POST', `/groups/${groupId}/patterns/${patternId}/apply`, { cookie: ana, body: { target: { kind: 'group' }, from: '2027-09-01', to: '2027-09-03' } });
    assert.deepEqual(plan.body, { filled: 3 });
    const bad = await call('POST', `/groups/${groupId}/patterns/${patternId}/apply`, { cookie: ana, body: { target: { kind: 'user', id: '00000000-0000-4000-8000-000000000000' }, from: '2027-09-01', to: '2027-09-03' } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.message, 'Esa persona no pertenece al grupo');
  });

  test('se cambia y se retira un ciclo', async () => {
    const renamed = await call('PATCH', `/groups/${groupId}/patterns/${patternId}`, { cookie: ana, body: { name: 'Corto' } });
    assert.equal(renamed.body.name, 'Corto');
    assert.equal((await call('PATCH', `/groups/${groupId}/patterns/${patternId}`, { cookie: ana, body: { archived: true } })).status, 200);
    assert.deepEqual((await call('GET', `/groups/${groupId}/patterns`, { cookie: ana })).body, []);
  });
});

describe('Festivos (F3, H1)', () => {
  // Grupo 1 de A: Ana lo administra; Carmen es trabajadora.
  let carmen = '';
  let groupId = '';
  const holidays = async (cookie: string, from: string, to: string) => {
    const res = await call('GET', `/groups/${groupId}/roster?from=${from}&to=${to}`, { cookie });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return (res.body.holidays as { day: string; name: string; scope: string }[]).map((h) => `${h.day} ${h.scope} ${h.name}`);
  };

  before(async () => {
    carmen = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'carmen@example.com', password: 'contraseña-de-prueba' } })).cookie;
    groupId = (await call('GET', `/organizations/${orgA}/groups`, { cookie: ana })).body[0].id;
  });

  test('apagado al principio: el cuadrante no trae festivos', async () => {
    assert.equal((await call('GET', `/groups/${groupId}`, { cookie: ana })).body.settings.holidaysVisible, false);
    assert.deepEqual(await holidays(ana, '2027-10-01', '2027-10-31'), []);
  });

  test('al activarlo sin comunidad, solo los de toda España', async () => {
    const res = await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { holidaysVisible: true } });
    assert.equal(res.body.holidaysVisible, true);
    assert.equal(res.body.holidayRegion, null);
    assert.deepEqual(await holidays(carmen, '2027-10-01', '2027-10-31'), ['2027-10-12 national Fiesta Nacional de España']);
  });

  test('con comunidad, también los suyos', async () => {
    const res = await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { holidayRegion: 'VC' } });
    assert.equal(res.body.holidayRegion, 'VC');
    assert.deepEqual(await holidays(carmen, '2027-10-01', '2027-10-31'),
      ['2027-10-09 regional Día de la Comunitat Valenciana', '2027-10-12 national Fiesta Nacional de España']);
    assert.equal((await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { holidayRegion: 'XX' } })).status, 400);
    // Cambiar otro ajuste no borra la comunidad.
    assert.equal((await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { holidaysVisible: true } })).body.holidayRegion, 'VC');
  });

  test('el administrador añade y quita festivos locales; un trabajador no', async () => {
    assert.equal((await call('POST', `/groups/${groupId}/holidays`, { cookie: carmen, body: { day: '2027-10-07', name: 'Fiesta del pueblo' } })).status, 403);
    const added = await call('POST', `/groups/${groupId}/holidays`, { cookie: ana, body: { day: '2027-10-07', name: 'Fiesta del pueblo' } });
    assert.equal(added.status, 201);
    const again = await call('POST', `/groups/${groupId}/holidays`, { cookie: ana, body: { day: '2027-10-07', name: 'Otra' } });
    assert.equal(again.status, 409);
    assert.equal(again.body.message, 'Ese día ya tiene un festivo local');
    assert.deepEqual(await holidays(carmen, '2027-10-01', '2027-10-31'), ['2027-10-07 local Fiesta del pueblo',
      '2027-10-09 regional Día de la Comunitat Valenciana', '2027-10-12 national Fiesta Nacional de España']);

    const year = await call('GET', `/groups/${groupId}/holidays?year=2027`, { cookie: ana });
    assert.equal(year.body.hasOfficialData, true);
    assert.equal(year.body.official.length, 12);
    assert.deepEqual(year.body.local.map((h: { name: string }) => h.name), ['Fiesta del pueblo']);
    assert.equal((await call('GET', `/groups/${groupId}/holidays?year=2030`, { cookie: ana })).body.hasOfficialData, false);
    assert.equal((await call('GET', `/groups/${groupId}/holidays?year=2027`, { cookie: carmen })).status, 403);

    assert.equal((await call('DELETE', `/groups/${groupId}/holidays/${added.body.id}`, { cookie: ana })).status, 200);
    assert.equal((await call('DELETE', `/groups/${groupId}/holidays/${added.body.id}`, { cookie: ana })).status, 404);
  });

  test('al apagarlo dejan de verse', async () => {
    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { holidaysVisible: false } });
    assert.deepEqual(await holidays(carmen, '2027-10-01', '2027-10-31'), []);
  });
});

describe('Descansos y horas (B2) y abreviaturas (V3)', () => {
  // Grupo 1 de A: Ana lo administra; Carmen es trabajadora.
  let carmen = '';
  let groupId = '';
  let carmenId = '';
  const ids: Record<string, string> = {};
  const period = (cookie: string) => call('GET', `/groups/${groupId}/roster?from=2028-01-03&to=2028-01-09`, { cookie });

  before(async () => {
    carmen = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'carmen@example.com', password: 'contraseña-de-prueba' } })).cookie;
    groupId = (await call('GET', `/organizations/${orgA}/groups`, { cookie: ana })).body[0].id;
    carmenId = ((await call('GET', `/groups/${groupId}/members`, { cookie: ana })).body as { id: string; email: string }[])
      .find((m) => m.email === 'carmen@example.com')!.id;
    for (const [name, startsAt, endsAt] of [['Temprano', '06:00', '14:00'], ['Nocturno', '22:00', '06:00']] as const) {
      const res = await call('POST', `/groups/${groupId}/shift-types`, { cookie: ana, body: { kind: 'shift', name, color: '#3949AB', startsAt, endsAt } });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      ids[name] = res.body.id;
    }
    await call('PUT', `/groups/${groupId}/roster/${carmenId}/2028-01-03`, { cookie: ana, body: { shiftTypeIds: [ids['Nocturno']] } });
    await call('PUT', `/groups/${groupId}/roster/${carmenId}/2028-01-04`, { cookie: ana, body: { shiftTypeIds: [ids['Temprano']] } });
  });

  test('si dos abreviaturas coinciden, pasan a tres letras (V3)', async () => {
    const types = (await call('GET', `/groups/${groupId}/shift-types`, { cookie: carmen })).body as { name: string; abbr: string }[];
    const abbr = (name: string) => types.find((t) => t.name === name)?.abbr;
    assert.equal(abbr('Temprano'), 'Te');
    // «Nocturno» choca con «Noche» («No»): las dos pasan a tres letras.
    assert.equal(abbr('Noche'), 'Noc');
    assert.equal(abbr('Nocturno'), 'Not');
    const roster = await period(carmen);
    assert.equal(roster.body.types.find((t: { name: string }) => t.name === 'Nocturno').abbr, 'Not');
  });

  test('apagado al principio: no hay avisos', async () => {
    assert.deepEqual((await period(ana)).body.warnings, []);
  });

  test('al activarlo, el administrador ve el aviso de descanso; el trabajador no', async () => {
    const res = await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { restCheck: true } });
    assert.deepEqual([res.body.restCheck, res.body.minRestHours, res.body.maxWeekHours], [true, 12, 40]);
    assert.deepEqual((await period(ana)).body.warnings, [{ owner: `u:${carmenId}`, day: '2028-01-04', kind: 'rest', hours: 0 }]);
    assert.deepEqual((await period(carmen)).body.warnings, []);
  });

  test('cada grupo cambia los límites, y se validan', async () => {
    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { minRestHours: 0, maxWeekHours: 15 } });
    assert.deepEqual((await period(ana)).body.warnings, [{ owner: `u:${carmenId}`, day: '2028-01-03', kind: 'week', hours: 16 }]);
    assert.equal((await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { maxWeekHours: 0 } })).status, 400);
    assert.equal((await call('PATCH', `/groups/${groupId}/settings`, { cookie: carmen, body: { restCheck: false } })).status, 403);
    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { restCheck: false, minRestHours: 12, maxWeekHours: 40 } });
  });
});

describe('Borrar un grupo (A5)', () => {
  test('solo el administrador de la organización; se borra con todo lo suyo', async () => {
    const carmen = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'carmen@example.com', password: 'contraseña-de-prueba' } })).cookie;
    const groupId = (await call('POST', `/organizations/${orgA}/groups`, { cookie: ana, body: { name: 'Para borrar', iWork: false } })).body.id as string;
    const types: Record<string, string> = {};
    for (const t of (await call('GET', `/groups/${groupId}/shift-types`, { cookie: ana })).body as { id: string; name: string }[]) types[t.name] = t.id;
    // Con datos: turno del grupo, un ficticio con un día, un festivo local y el enlace de invitación.
    assert.equal((await call('PUT', `/groups/${groupId}/roster/plan/2027-06-01`, { cookie: ana, body: { shiftTypeIds: [types['Mañana']] } })).status, 200);
    const ph = await call('POST', `/groups/${groupId}/roster/placeholders`, { cookie: ana, body: { name: 'Empleado 1' } });
    assert.equal((await call('PUT', `/groups/${groupId}/roster/placeholders/${ph.body.id}/2027-06-02`, { cookie: ana, body: { shiftTypeIds: [types['Noche']] } })).status, 200);
    assert.equal((await call('POST', `/groups/${groupId}/holidays`, { cookie: ana, body: { day: '2027-06-03', name: 'Fiesta' } })).status, 201);
    assert.equal((await call('GET', `/groups/${groupId}/invitation`, { cookie: ana })).status, 200);

    assert.equal((await call('GET', `/groups/${groupId}`, { cookie: ana })).body.permissions.delete, true);
    assert.equal((await call('GET', `/groups/${groupId}`, { cookie: carmen })).body.permissions.delete, false);
    assert.equal((await call('DELETE', `/groups/${groupId}`, { cookie: carmen })).status, 403);

    const res = await call('DELETE', `/groups/${groupId}`, { cookie: ana });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal((await call('GET', `/groups/${groupId}`, { cookie: ana })).status, 404);
    const groups = (await call('GET', `/organizations/${orgA}/groups`, { cookie: ana })).body as { id: string }[];
    assert.ok(!groups.some((g) => g.id === groupId));
    for (const table of ['shift_types', 'roster_assignments', 'roster_placeholders', 'group_holidays', 'group_invitations']) {
      assert.equal((await sql(ownerUrl, `SELECT count(*) FROM ${table} WHERE group_id = '${groupId}'`))[0]![0], '0', table);
    }
    assert.equal((await call('DELETE', `/groups/${groupId}`, { cookie: ana })).status, 404);
  });
});

describe('Borrar una organización (A6)', () => {
  test('solo su administrador; se borra con sus miembros, grupos y todo lo de ellos', async () => {
    const carmen = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'carmen@example.com', password: 'contraseña-de-prueba' } })).cookie;
    const orgId = (await call('POST', '/organizations', { cookie: ana, body: { name: 'Organización para borrar' } })).body.id as string;
    const groupId = (await call('POST', `/organizations/${orgId}/groups`, { cookie: ana, body: { name: 'Grupo', iWork: false } })).body.id as string;
    const types: Record<string, string> = {};
    for (const t of (await call('GET', `/groups/${groupId}/shift-types`, { cookie: ana })).body as { id: string; name: string }[]) types[t.name] = t.id;
    assert.equal((await call('PUT', `/groups/${groupId}/roster/plan/2027-06-01`, { cookie: ana, body: { shiftTypeIds: [types['Mañana']] } })).status, 200);
    // Carmen entra como trabajadora.
    const token = (await call('GET', `/groups/${groupId}/invitation`, { cookie: ana })).body.token as string;
    const requestId = (await call('POST', `/invitations/${token}/join`, { cookie: carmen })).body.requestId as string;
    assert.equal((await call('POST', `/groups/${groupId}/join-requests/${requestId}/approve`, { cookie: ana })).status, 200);
    assert.ok(((await call('GET', '/organizations', { cookie: carmen })).body as { id: string }[]).some((o) => o.id === orgId));

    assert.equal((await call('DELETE', `/organizations/${orgId}`, { cookie: carmen })).status, 403);
    assert.equal((await call('DELETE', `/organizations/${orgA}`, { cookie: bruno })).status, 403);

    const res = await call('DELETE', `/organizations/${orgId}`, { cookie: ana });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    for (const cookie of [ana, carmen]) {
      assert.ok(!((await call('GET', '/organizations', { cookie })).body as { id: string }[]).some((o) => o.id === orgId));
    }
    assert.equal((await call('GET', `/groups/${groupId}`, { cookie: ana })).status, 404);
    for (const table of ['organization_memberships', 'groups', 'group_memberships', 'shift_types', 'roster_assignments', 'group_invitations']) {
      assert.equal((await sql(ownerUrl, `SELECT count(*) FROM ${table} WHERE organization_id = '${orgId}'`))[0]![0], '0', table);
    }
    // El registro de auditoría se conserva.
    assert.notEqual((await sql(ownerUrl, `SELECT count(*) FROM audit_events WHERE organization_id = '${orgId}'`))[0]![0], '0');
    assert.equal((await call('DELETE', `/organizations/${orgId}`, { cookie: ana })).status, 404);
    // La organización A sigue intacta.
    assert.equal((await call('GET', `/organizations/${orgA}/groups`, { cookie: ana })).status, 200);
  });
});

describe('Solicitudes (R1, R2)', () => {
  let carmen = '';
  let groupId = '';
  let carmenId = '';
  let brunoId = '';
  const types: Record<string, string> = {};
  const ask = (cookie: string, name: string, from: string, to: string, note?: string) =>
    call('POST', `/groups/${groupId}/requests`, { cookie, body: { shiftTypeId: types[name], from, to, note } });
  const carmenDays = async (from: string, to: string) => {
    const res = await call('GET', `/groups/${groupId}/roster?from=${from}&to=${to}`, { cookie: ana });
    const names = Object.fromEntries(Object.entries(types).map(([n, id]) => [id, n]));
    return (res.body.assignments as { userId: string | null; day: string; shiftTypeId: string }[])
      .filter((a) => a.userId === carmenId).map((a) => `${a.day} ${names[a.shiftTypeId]}`).sort();
  };

  before(async () => {
    carmen = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'carmen@example.com', password: 'contraseña-de-prueba' } })).cookie;
    groupId = (await call('POST', `/organizations/${orgA}/groups`, { cookie: ana, body: { name: 'Grupo con solicitudes', iWork: false } })).body.id;
    for (const t of (await call('GET', `/groups/${groupId}/shift-types`, { cookie: ana })).body as { id: string; name: string }[]) types[t.name] = t.id;
    const token = (await call('GET', `/groups/${groupId}/invitation`, { cookie: ana })).body.token as string;
    for (const cookie of [carmen, bruno]) {
      const requestId = (await call('POST', `/invitations/${token}/join`, { cookie })).body.requestId as string;
      assert.equal((await call('POST', `/groups/${groupId}/join-requests/${requestId}/approve`, { cookie: ana })).status, 200);
    }
    carmenId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'carmen@example.com'`))[0]![0]!;
    brunoId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'bruno@example.com'`))[0]![0]!;
  });

  test('solo se puede pedir lo que el administrador activa', async () => {
    const list = await call('GET', `/groups/${groupId}/requests`, { cookie: carmen });
    assert.equal(list.body.canRequest, true);
    assert.equal(list.body.canApprove, false);
    assert.equal(list.body.delegation, null);
    // «Libre» no se puede pedir; Vacaciones y Asuntos propios vienen ya activados.
    const no = await ask(carmen, 'Libre', '2030-08-02', '2030-08-04');
    assert.equal(no.status, 400);
    assert.match(no.body.message, /no se puede pedir/);
    assert.equal((await call('PATCH', `/groups/${groupId}/shift-types/${types['Vacaciones']}`, { cookie: carmen, body: { requestable: true } })).status, 403);
    for (const name of ['Vacaciones', 'Asuntos propios']) {
      const res = await call('PATCH', `/groups/${groupId}/shift-types/${types[name]}`, { cookie: ana, body: { requestable: true } });
      assert.equal(res.body.requestable, true);
    }
    // R5: solo se piden días libres, no turnos.
    assert.equal((await call('PATCH', `/groups/${groupId}/shift-types/${types['Tarde']}`, { cookie: ana, body: { requestable: true } })).status, 400);
    assert.equal((await ask(carmen, 'Tarde', '2030-08-20', '2030-08-20')).status, 400);
  });

  test('pedir días: sin solapar, sin días pasados', async () => {
    const res = await ask(carmen, 'Vacaciones', '2030-08-02', '2030-08-04', 'Viaje');
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.status, 'pending');
    assert.equal(res.body.userName, 'Carmen');
    assert.equal((await ask(carmen, 'Asuntos propios', '2030-08-04', '2030-08-04')).status, 409);
    assert.equal((await ask(carmen, 'Asuntos propios', '2020-01-01', '2020-01-01')).status, 400);
    assert.equal((await ask(carmen, 'Asuntos propios', '2030-08-10', '2030-08-09')).status, 400);
  });

  test('aprobar cambia el cuadrante; nadie más lo ve ni lo aprueba', async () => {
    const pending = (await call('GET', `/groups/${groupId}/requests`, { cookie: ana })).body;
    assert.equal(pending.canApprove, true);
    assert.equal(pending.pending.length, 1);
    const id = pending.pending[0].id as string;
    assert.deepEqual((await call('GET', `/groups/${groupId}/requests`, { cookie: bruno })).body.pending, []);
    assert.equal((await call('POST', `/groups/${groupId}/requests/${id}/approve`, { cookie: bruno, body: {} })).status, 404);
    assert.equal((await call('POST', `/groups/${groupId}/requests/${id}/approve`, { cookie: carmen, body: {} })).status, 404);
    const ok = await call('POST', `/groups/${groupId}/requests/${id}/approve`, { cookie: ana, body: { note: 'Disfrútalas' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.status, 'approved');
    assert.equal(ok.body.resolutionNote, 'Disfrútalas');
    assert.equal((await call('POST', `/groups/${groupId}/requests/${id}/reject`, { cookie: ana, body: {} })).status, 409);
    assert.deepEqual(await carmenDays('2030-08-01', '2030-08-05'), ['2030-08-02 Vacaciones', '2030-08-03 Vacaciones', '2030-08-04 Vacaciones']);
    const mine = (await call('GET', `/groups/${groupId}/requests`, { cookie: carmen })).body.mine;
    assert.equal(mine[0].status, 'approved');
  });

  test('rechazar no toca el cuadrante; anular solo lo pendiente y propio', async () => {
    const tarde = (await ask(carmen, 'Asuntos propios', '2030-09-01', '2030-09-01')).body.id as string;
    assert.equal((await call('POST', `/groups/${groupId}/requests/${tarde}/reject`, { cookie: ana, body: { note: 'Ese día no' } })).body.status, 'rejected');
    assert.deepEqual(await carmenDays('2030-09-01', '2030-09-01'), []);
    const again = (await ask(carmen, 'Asuntos propios', '2030-09-02', '2030-09-02')).body.id as string;
    assert.equal((await call('POST', `/groups/${groupId}/requests/${again}/cancel`, { cookie: bruno })).status, 404);
    assert.equal((await call('POST', `/groups/${groupId}/requests/${again}/cancel`, { cookie: carmen })).body.status, 'cancelled');
    assert.equal((await call('POST', `/groups/${groupId}/requests/${again}/cancel`, { cookie: carmen })).status, 409);
  });

  test('delegar la aprobación en un miembro, que aprueba las de todos, también las suyas', async () => {
    assert.equal((await call('PUT', `/groups/${groupId}/requests/delegation`, { cookie: bruno, body: { enabled: true, delegateId: brunoId } })).status, 403);
    assert.equal((await call('PUT', `/groups/${groupId}/requests/delegation`, { cookie: ana, body: { enabled: true, delegateId: null } })).status, 400);
    const set = await call('PUT', `/groups/${groupId}/requests/delegation`, { cookie: ana, body: { enabled: true, delegateId: brunoId } });
    assert.deepEqual(set.body, { enabled: true, delegateId: brunoId, delegateName: 'Bruno' });
    assert.equal((await call('GET', `/groups/${groupId}`, { cookie: bruno })).body.permissions.resolveRequests, true);

    const id = (await ask(carmen, 'Asuntos propios', '2030-10-01', '2030-10-01')).body.id as string;
    assert.equal((await call('POST', `/groups/${groupId}/requests/${id}/approve`, { cookie: bruno, body: {} })).body.status, 'approved');
    assert.deepEqual(await carmenDays('2030-10-01', '2030-10-01'), ['2030-10-01 Asuntos propios']);

    const own = (await ask(bruno, 'Asuntos propios', '2030-10-02', '2030-10-02')).body.id as string;
    assert.ok((await call('GET', `/groups/${groupId}/requests`, { cookie: bruno })).body.pending.some((r: { id: string }) => r.id === own));

    await call('PUT', `/groups/${groupId}/requests/delegation`, { cookie: ana, body: { enabled: false, delegateId: brunoId } });
    assert.equal((await call('GET', `/groups/${groupId}/requests`, { cookie: bruno })).body.canApprove, false);
    assert.equal((await call('POST', `/groups/${groupId}/requests/${own}/reject`, { cookie: bruno, body: {} })).status, 404);
    assert.equal((await call('POST', `/groups/${groupId}/requests/${own}/approve`, { cookie: ana, body: {} })).status, 200);
    // Con la delegación puesta, el responsable también resuelve las suyas.
    await call('PUT', `/groups/${groupId}/requests/delegation`, { cookie: ana, body: { enabled: true, delegateId: brunoId } });
    const mine = (await ask(bruno, 'Asuntos propios', '2030-10-03', '2030-10-03')).body.id as string;
    assert.equal((await call('POST', `/groups/${groupId}/requests/${mine}/approve`, { cookie: bruno, body: {} })).body.status, 'approved');
    await call('PUT', `/groups/${groupId}/requests/delegation`, { cookie: ana, body: { enabled: false, delegateId: brunoId } });
  });

  test('en modalidad de solo consulta no se pide', async () => {
    await sql(ownerUrl, `UPDATE group_memberships SET access_mode = 'read_only' WHERE group_id = '${groupId}' AND user_id = '${carmenId}'`);
    assert.equal((await call('GET', `/groups/${groupId}/requests`, { cookie: carmen })).body.canRequest, false);
    assert.equal((await ask(carmen, 'Asuntos propios', '2030-11-01', '2030-11-01')).status, 403);
    await sql(ownerUrl, `UPDATE group_memberships SET access_mode = 'requests' WHERE group_id = '${groupId}' AND user_id = '${carmenId}'`);
  });

  test('límite de personas libres el mismo día: avisa, no bloquea (R6)', async () => {
    assert.equal((await call('PUT', `/groups/${groupId}/requests/settings`, { cookie: carmen, body: { dailyLimit: 1, visibleToMembers: false } })).status, 403);
    const set = await call('PUT', `/groups/${groupId}/requests/settings`, { cookie: ana, body: { dailyLimit: 1, visibleToMembers: false } });
    assert.deepEqual(set.body, { dailyLimit: 1, visibleToMembers: false });
    const a = (await ask(carmen, 'Vacaciones', '2030-12-01', '2030-12-03')).body.id as string;
    let list = (await call('GET', `/groups/${groupId}/requests`, { cookie: ana })).body;
    assert.deepEqual(list.settings, { dailyLimit: 1, visibleToMembers: false });
    assert.deepEqual(list.pending.find((r: { id: string }) => r.id === a).fullDays, []);
    const b = (await ask(bruno, 'Asuntos propios', '2030-12-03', '2030-12-04')).body.id as string;
    list = (await call('GET', `/groups/${groupId}/requests`, { cookie: ana })).body;
    const full = (id: string) => list.pending.find((r: { id: string }) => r.id === id).fullDays;
    assert.deepEqual(full(a), [{ day: '2030-12-03', approved: 0, pending: 2, limit: 1 }]);
    assert.deepEqual(full(b), [{ day: '2030-12-03', approved: 0, pending: 2, limit: 1 }]);
    // Aprobada una, el día sigue lleno; el administrador puede aprobar la otra igualmente.
    await call('POST', `/groups/${groupId}/requests/${a}/approve`, { cookie: ana, body: {} });
    list = (await call('GET', `/groups/${groupId}/requests`, { cookie: ana })).body;
    assert.deepEqual(full(b), [{ day: '2030-12-03', approved: 1, pending: 1, limit: 1 }]);
    assert.equal((await call('POST', `/groups/${groupId}/requests/${b}/approve`, { cookie: ana, body: {} })).status, 200);
    // Los ajustes solo llegan a quien administra.
    assert.equal((await call('GET', `/groups/${groupId}/requests`, { cookie: carmen })).body.settings, null);
  });

  test('quién ha pedido: solo si el administrador lo permite, sin motivo de salud (R7)', async () => {
    assert.deepEqual((await call('GET', `/groups/${groupId}/requests`, { cookie: carmen })).body.board, []);
    const admin = (await call('GET', `/groups/${groupId}/requests`, { cookie: ana })).body.board as { userName: string; from: string }[];
    assert.ok(admin.some((e) => e.userName === 'Carmen' && e.from === '2030-12-01'));
    await call('PUT', `/groups/${groupId}/requests/settings`, { cookie: ana, body: { dailyLimit: null, visibleToMembers: true } });
    const seen = (await call('GET', `/groups/${groupId}/requests`, { cookie: carmen })).body.board as { userName: string; shiftTypeId: string; status: string }[];
    assert.ok(seen.length > 0);
    assert.ok(seen.every((e) => e.userName === 'Bruno'));
    assert.ok(seen.some((e) => e.shiftTypeId === types['Asuntos propios'] && e.status === 'approved'));
  });
});

describe('Saldos (R3, R4)', () => {
  let carmen = '';
  let groupId = '';
  let carmenId = '';
  let brunoId = '';
  const types: Record<string, string> = {};
  const vacation = async (cookie: string, userId: string) => {
    const res = await call('GET', `/groups/${groupId}/balances?year=2030`, { cookie });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const person = (res.body.people as { userId: string; items: { shiftTypeId: string }[] }[]).find((p) => p.userId === userId);
    return person?.items.find((i) => i.shiftTypeId === types['Vacaciones']) as
      { allowed: number; adjusted: boolean; used: number; pending: number; remaining: number } | undefined;
  };
  const setDay = (userId: string, day: string, names: string[]) =>
    call('PUT', `/groups/${groupId}/roster/${userId}/${day}`, { cookie: ana, body: { shiftTypeIds: names.map((n) => types[n]) } });

  before(async () => {
    carmen = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'carmen@example.com', password: 'contraseña-de-prueba' } })).cookie;
    groupId = (await call('POST', `/organizations/${orgA}/groups`, { cookie: ana, body: { name: 'Grupo con saldos', iWork: false } })).body.id;
    for (const t of (await call('GET', `/groups/${groupId}/shift-types`, { cookie: ana })).body as { id: string; name: string }[]) types[t.name] = t.id;
    const token = (await call('GET', `/groups/${groupId}/invitation`, { cookie: ana })).body.token as string;
    for (const cookie of [carmen, bruno]) {
      const requestId = (await call('POST', `/invitations/${token}/join`, { cookie })).body.requestId as string;
      await call('POST', `/groups/${groupId}/join-requests/${requestId}/approve`, { cookie: ana });
    }
    carmenId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'carmen@example.com'`))[0]![0]!;
    brunoId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'bruno@example.com'`))[0]![0]!;
  });

  test('las ausencias con días al año tienen saldo; cada uno ve el suyo', async () => {
    assert.equal((await call('PATCH', `/groups/${groupId}/shift-types/${types['Mañana']}`, { cookie: ana, body: { annualDays: 5 } })).status, 400);
    const res = await call('PATCH', `/groups/${groupId}/shift-types/${types['Vacaciones']}`, { cookie: ana, body: { annualDays: 5, requestable: true } });
    assert.equal(res.body.annualDays, 5);
    const mine = (await call('GET', `/groups/${groupId}/balances?year=2030`, { cookie: carmen })).body;
    assert.equal(mine.counts, 'work_days');
    assert.equal(mine.canConfigure, false);
    assert.deepEqual(mine.people.map((p: { name: string }) => p.name), ['Carmen']);
    assert.deepEqual(mine.people[0].items, [{ shiftTypeId: types['Vacaciones'], allowed: 5, adjusted: false, used: 0, pending: 0, remaining: 5 }]);
    const all = (await call('GET', `/groups/${groupId}/balances?year=2030`, { cookie: ana })).body;
    assert.equal(all.people.length, 2);
  });

  test('solo descuenta los días que tocaba trabajar; lo pendiente también se ve', async () => {
    for (const day of ['2030-03-04', '2030-03-05', '2030-03-06', '2030-03-07', '2030-03-08']) {
      assert.equal((await setDay(carmenId, day, ['Mañana'])).status, 200);
    }
    // Del lunes 4 al domingo 10: 7 días, de los que trabajaba 5.
    const created = await call('POST', `/groups/${groupId}/requests`, { cookie: carmen, body: { shiftTypeId: types['Vacaciones'], from: '2030-03-04', to: '2030-03-10' } });
    assert.equal(created.body.days, 5);
    assert.deepEqual(created.body.balance, { allowed: 5, adjusted: false, used: 0, pending: 5, remaining: 0 });
    assert.deepEqual(await vacation(carmen, carmenId), { shiftTypeId: types['Vacaciones'], allowed: 5, adjusted: false, used: 0, pending: 5, remaining: 0 });
    const pending = (await call('GET', `/groups/${groupId}/requests`, { cookie: ana })).body.pending[0];
    assert.equal(pending.days, 5);
    await call('POST', `/groups/${groupId}/requests/${pending.id}/approve`, { cookie: ana, body: {} });
    assert.equal((await vacation(ana, carmenId))!.used, 5);
    assert.equal((await vacation(ana, carmenId))!.remaining, 0);
  });

  test('con días naturales cuenta todos; el grupo elige', async () => {
    assert.equal((await call('PUT', `/groups/${groupId}/balances/settings`, { cookie: carmen, body: { counts: 'calendar_days' } })).status, 403);
    assert.deepEqual((await call('PUT', `/groups/${groupId}/balances/settings`, { cookie: ana, body: { counts: 'calendar_days' } })).body, { counts: 'calendar_days' });
    assert.equal((await vacation(ana, carmenId))!.used, 7);
    assert.equal((await vacation(ana, carmenId))!.remaining, -2);
    await call('PUT', `/groups/${groupId}/balances/settings`, { cookie: ana, body: { counts: 'work_days' } });
  });

  test('lo puesto a mano también cuenta, y volver a guardar el día no lo pierde', async () => {
    await setDay(brunoId, '2030-04-01', ['Vacaciones']); // ese día no trabajaba
    assert.equal((await vacation(ana, brunoId))!.used, 0);
    await setDay(brunoId, '2030-04-02', ['Mañana']);
    await setDay(brunoId, '2030-04-02', ['Vacaciones']); // sí trabajaba
    assert.equal((await vacation(ana, brunoId))!.used, 1);
    await setDay(brunoId, '2030-04-02', ['Vacaciones']);
    assert.equal((await vacation(ana, brunoId))!.used, 1);
    await call('PUT', `/groups/${groupId}/balances/settings`, { cookie: ana, body: { counts: 'calendar_days' } });
    assert.equal((await vacation(ana, brunoId))!.used, 2);
    await call('PUT', `/groups/${groupId}/balances/settings`, { cookie: ana, body: { counts: 'work_days' } });
  });

  test('el administrador ajusta los días de una persona un año', async () => {
    const body = { shiftTypeId: types['Vacaciones'], year: 2030, days: 10 };
    assert.equal((await call('PUT', `/groups/${groupId}/balances/${carmenId}`, { cookie: carmen, body })).status, 403);
    assert.equal((await call('PUT', `/groups/${groupId}/balances/${carmenId}`, { cookie: ana, body: { ...body, shiftTypeId: types['Mañana'] } })).status, 400);
    const set = await call('PUT', `/groups/${groupId}/balances/${carmenId}`, { cookie: ana, body });
    assert.deepEqual(set.body, { userId: carmenId, shiftTypeId: types['Vacaciones'], allowed: 10, adjusted: true, used: 5, pending: 0, remaining: 5 });
    assert.equal((await vacation(ana, brunoId))!.allowed, 5);
    const back = await call('PUT', `/groups/${groupId}/balances/${carmenId}`, { cookie: ana, body: { ...body, days: null } });
    assert.equal(back.body.allowed, 5);
    assert.equal(back.body.adjusted, false);
  });
});

describe('Normas de reparto (R8, R9)', () => {
  let carmen = '';
  let groupId = '';
  let carmenId = '';
  const types: Record<string, string> = {};
  const ask = async (cookie: string, name: string, day: string) => {
    const res = await call('POST', `/groups/${groupId}/requests`, { cookie, body: { shiftTypeId: types[name], from: day, to: day } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.id as string;
  };
  /** Quiénes piden ese día, en orden, con ✓ a quien le toca. */
  const ranking = async (day: string) => {
    const pending = (await call('GET', `/groups/${groupId}/requests`, { cookie: ana })).body.pending as
      { fullDays: { day: string; ranking?: { userName: string; wins: boolean; tied: boolean; kind: string; daysOff: number | null }[] }[] }[];
    const d = pending.flatMap((r) => r.fullDays).find((f) => f.day === day);
    return d?.ranking?.map((r) => `${r.userName}${r.wins ? ' ✓' : r.tied ? ' =' : ''} ${r.kind} ${r.daysOff ?? '-'}`);
  };
  const DAYS = ['weekend', 'night', 'weekend_night', 'other'];
  const settings = (body: object) => call('PUT', `/groups/${groupId}/allocation`, { cookie: ana, body });

  before(async () => {
    carmen = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'carmen@example.com', password: 'contraseña-de-prueba' } })).cookie;
    groupId = (await call('POST', `/organizations/${orgA}/groups`, { cookie: ana, body: { name: 'Grupo con reparto', iWork: false } })).body.id;
    await call('POST', `/groups/${groupId}/shift-types`, { cookie: ana, body: { kind: 'absence', name: 'Formación', color: '#123456', requestable: true } });
    for (const t of (await call('GET', `/groups/${groupId}/shift-types`, { cookie: ana })).body as { id: string; name: string }[]) types[t.name] = t.id;
    for (const name of ['Vacaciones', 'Asuntos propios']) {
      await call('PATCH', `/groups/${groupId}/shift-types/${types[name]}`, { cookie: ana, body: { requestable: true } });
    }
    const token = (await call('GET', `/groups/${groupId}/invitation`, { cookie: ana })).body.token as string;
    for (const cookie of [carmen, bruno]) {
      const requestId = (await call('POST', `/invitations/${token}/join`, { cookie })).body.requestId as string;
      await call('POST', `/groups/${groupId}/join-requests/${requestId}/approve`, { cookie: ana });
    }
    carmenId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'carmen@example.com'`))[0]![0]!;
    await call('PUT', `/groups/${groupId}/requests/settings`, { cookie: ana, body: { dailyLimit: 1, visibleToMembers: false } });
  });

  test('turnos de noche: «Noche» lo es; una ausencia no puede serlo', async () => {
    const list = (await call('GET', `/groups/${groupId}/shift-types`, { cookie: ana })).body as { name: string; isNight: boolean }[];
    assert.deepEqual(list.filter((t) => t.isNight).map((t) => t.name), ['Noche']);
    assert.equal((await call('PATCH', `/groups/${groupId}/shift-types/${types['Vacaciones']}`, { cookie: ana, body: { isNight: true } })).status, 400);
    assert.equal((await call('PATCH', `/groups/${groupId}/shift-types/${types['Tarde']}`, { cookie: ana, body: { isNight: true } })).body.isNight, true);
    await call('PATCH', `/groups/${groupId}/shift-types/${types['Tarde']}`, { cookie: ana, body: { isNight: false } });
  });

  test('solo el administrador configura las normas; apagadas no proponen nada', async () => {
    assert.equal((await call('GET', `/groups/${groupId}/allocation`, { cookie: carmen })).status, 403);
    const conf = (await call('GET', `/groups/${groupId}/allocation`, { cookie: ana })).body;
    assert.equal(conf.enabled, false);
    assert.deepEqual(conf.criteria, []);
    assert.deepEqual(conf.order.map((t: { name: string }) => t.name), ['Vacaciones', 'Asuntos propios', 'Formación']);
    assert.equal(conf.people.length, 2);
    await ask(carmen, 'Asuntos propios', '2031-02-03');
    await ask(bruno, 'Vacaciones', '2031-02-03');
    assert.equal(await ranking('2031-02-03'), undefined);
  });

  test('las vacaciones van delante; los demás permisos, en el orden del administrador', async () => {
    await settings({ enabled: true, criteria: ['reason', ...DAYS, 'seniority'], seniorityFirst: false, order: [] });
    assert.deepEqual(await ranking('2031-02-03'), ['Bruno ✓ other 0', 'Carmen other 0']); // lunes
    await ask(carmen, 'Asuntos propios', '2031-02-10');
    await ask(bruno, 'Formación', '2031-02-10');
    assert.deepEqual(await ranking('2031-02-10'), ['Carmen ✓ other 0', 'Bruno other 0']);
    const conf = (await settings({ enabled: true, criteria: ['reason', ...DAYS, 'seniority'], seniorityFirst: false, order: [[types['Formación']], [types['Asuntos propios']]] })).body;
    assert.deepEqual(conf.order.map((t: { name: string }) => t.name), ['Vacaciones', 'Formación', 'Asuntos propios']);
    assert.deepEqual(await ranking('2031-02-10'), ['Bruno ✓ other 0', 'Carmen other 0']);
  });

  test('permisos igualados: deciden los días librados y la antigüedad; las vacaciones siguen delante', async () => {
    const equal = [[types['Vacaciones'], types['Asuntos propios'], types['Formación']]];
    const conf = (await settings({ enabled: true, criteria: ['reason', ...DAYS], seniorityFirst: false, order: equal })).body;
    assert.deepEqual(conf.order.map((t: { name: string; level: number }) => `${t.level} ${t.name}`),
      ['0 Vacaciones', '1 Asuntos propios', '1 Formación']);
    // Carmen (Asuntos propios) ya ha librado un laborable; Bruno (Formación), ninguno.
    const free = (names: string[]) =>
      call('PUT', `/groups/${groupId}/roster/${carmenId}/2031-01-14`, { cookie: ana, body: { shiftTypeIds: names.map((n) => types[n]) } });
    await free(['Vacaciones']);
    assert.deepEqual(await ranking('2031-02-10'), ['Bruno ✓ other 0', 'Carmen other 1']);
    // Con la misma igualdad y por antigüedad, Carmen.
    await call('PUT', `/groups/${groupId}/allocation/people/${carmenId}`, { cookie: ana, body: { seniority: '2010-01-01' } });
    await settings({ enabled: true, criteria: ['reason', 'seniority'], seniorityFirst: false, order: equal });
    assert.deepEqual(await ranking('2031-02-10'), ['Carmen ✓ other -', 'Bruno other -']);
    assert.deepEqual(await ranking('2031-02-03'), ['Bruno ✓ other -', 'Carmen other -']); // vacaciones de Bruno
    // Sin ningún parámetro activo no se mira ni el orden ni la antigüedad: empate, decide el administrador.
    await settings({ enabled: true, criteria: [], seniorityFirst: false, order: [[types['Formación']], [types['Asuntos propios']]] });
    assert.deepEqual(await ranking('2031-02-10'), ['Bruno = other -', 'Carmen = other -']);
    assert.deepEqual(await ranking('2031-02-03'), ['Bruno ✓ other -', 'Carmen other -']); // las vacaciones, siempre delante
    // Separados, manda el orden.
    await settings({ enabled: true, criteria: ['reason', 'seniority'], seniorityFirst: false, order: [[types['Formación']], [types['Asuntos propios']]] });
    assert.deepEqual(await ranking('2031-02-10'), ['Bruno ✓ other -', 'Carmen other -']);
    assert.equal((await settings({ enabled: true, criteria: ['reason', 'seniority'], seniorityFirst: false, order: [[types['Formación']], [types['Formación']]] })).status, 400);
    await free([]);
    await call('PUT', `/groups/${groupId}/allocation/people/${carmenId}`, { cookie: ana, body: { seniority: null } });
  });

  test('a igual motivo, quien menos ha librado ese tipo de día; o la antigüedad', async () => {
    // Carmen ya libró un sábado ese año; Bruno, ninguno.
    await settings({ enabled: true, criteria: ['reason', ...DAYS, 'seniority'], seniorityFirst: false, order: [] });
    await call('PUT', `/groups/${groupId}/roster/${carmenId}/2031-01-04`, { cookie: ana, body: { shiftTypeIds: [types['Vacaciones']] } });
    await ask(carmen, 'Vacaciones', '2031-03-08'); // sábado
    await ask(bruno, 'Vacaciones', '2031-03-08');
    assert.deepEqual(await ranking('2031-03-08'), ['Bruno ✓ weekend 0', 'Carmen weekend 1']);

    assert.equal((await call('PUT', `/groups/${groupId}/allocation/people/${carmenId}`, { cookie: carmen, body: { seniority: '2010-01-01' } })).status, 403);
    assert.deepEqual((await call('PUT', `/groups/${groupId}/allocation/people/${carmenId}`, { cookie: ana, body: { seniority: '2010-01-01' } })).body,
      { userId: carmenId, seniority: '2010-01-01' });
    await settings({ enabled: true, criteria: ['reason', ...DAYS, 'seniority'], seniorityFirst: true, order: [] });
    assert.deepEqual(await ranking('2031-03-08'), ['Carmen ✓ weekend 1', 'Bruno weekend 0']);
    await settings({ enabled: true, criteria: ['reason', ...DAYS], seniorityFirst: false, order: [] });
    assert.deepEqual(await ranking('2031-03-08'), ['Bruno ✓ weekend 0', 'Carmen weekend 1']);
    // Con los fines de semana sin activar, un sábado no los mira.
    await settings({ enabled: true, criteria: ['reason', 'other'], seniorityFirst: false, order: [] });
    assert.deepEqual(await ranking('2031-03-08'), ['Bruno = weekend -', 'Carmen = weekend -']);
    await settings({ enabled: true, criteria: ['reason', ...DAYS], seniorityFirst: false, order: [] });
  });

  test('una noche de fin de semana es otro tipo de día', async () => {
    const brunoId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'bruno@example.com'`))[0]![0]!;
    await call('PUT', `/groups/${groupId}/roster/${brunoId}/2031-03-15`, { cookie: ana, body: { shiftTypeIds: [types['Noche']] } });
    await ask(carmen, 'Vacaciones', '2031-03-15');
    await ask(bruno, 'Vacaciones', '2031-03-15');
    assert.deepEqual(await ranking('2031-03-15'), ['Bruno ✓ weekend_night 0', 'Carmen weekend 1']);
    // Si no se distinguen esas noches, para Bruno es un fin de semana más.
    await settings({ enabled: true, criteria: ['reason', 'weekend'], seniorityFirst: false, order: [] });
    assert.deepEqual(await ranking('2031-03-15'), ['Bruno ✓ weekend 0', 'Carmen weekend 1']);
  });
  test('si siguen empatados: quien menos ha librado en total o por ese motivo, sin vacaciones ni bajas (R9b)', async () => {
    const brunoId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'bruno@example.com'`))[0]![0]!;
    const put = (userId: string, day: string, name: string | null) =>
      call('PUT', `/groups/${groupId}/roster/${userId}/${day}`, { cookie: ana, body: { shiftTypeIds: name ? [types[name]] : [] } });
    // Carmen: 1 asunto propio y 4 días de vacaciones. Bruno: 3 días de formación.
    const days: [string, string, string][] = [
      [carmenId, '2032-01-12', 'Asuntos propios'],
      ...['2032-01-20', '2032-01-21', '2032-01-22', '2032-01-23'].map((d): [string, string, string] => [carmenId, d, 'Vacaciones']),
      ...['2032-01-13', '2032-01-14', '2032-01-15'].map((d): [string, string, string] => [brunoId, d, 'Formación']),
    ];
    for (const [who, day, name] of days) await put(who, day, name);
    await ask(carmen, 'Asuntos propios', '2032-02-01'); // domingo: ninguno ha librado un fin de semana
    await ask(bruno, 'Asuntos propios', '2032-02-01');
    const order = async () => {
      const pending = (await call('GET', `/groups/${groupId}/requests`, { cookie: ana })).body.pending as
        { fullDays: { day: string; ranking?: { userName: string; wins: boolean; tied: boolean; taken: { by: string; count: number } | null }[] }[] }[];
      const d = pending.flatMap((r) => r.fullDays).find((f) => f.day === '2032-02-01');
      return d?.ranking?.map((r) => `${r.userName}${r.wins ? ' ✓' : r.tied ? ' =' : ''} ${r.taken ? `${r.taken.by} ${r.taken.count}` : '-'}`);
    };
    const tiebreak = (value: string, order: (string | undefined)[][]) => settings({ enabled: true, criteria: ['reason', ...DAYS], seniorityFirst: false, tiebreak: value, order });
    const equal = [[types['Asuntos propios'], types['Formación']]];
    const apart = [[types['Asuntos propios']], [types['Formación']]];

    // En total, sin las vacaciones: Carmen 1, Bruno 3.
    assert.equal((await tiebreak('total', apart)).body.tiebreak, 'total');
    assert.deepEqual(await order(), ['Carmen ✓ total 1', 'Bruno total 3']);
    // Por motivo, con asuntos propios y formación al mismo nivel: cuentan como uno.
    await tiebreak('reason', equal);
    assert.deepEqual(await order(), ['Carmen ✓ reason 1', 'Bruno reason 3']);
    // Por motivo, separados: asuntos propios primero (Bruno 0, Carmen 1).
    await tiebreak('reason', apart);
    assert.deepEqual(await order(), ['Bruno ✓ reason 0', 'Carmen reason 1']);
    // Sin desempate, decide el administrador.
    await tiebreak('none', apart);
    assert.deepEqual(await order(), ['Bruno = -', 'Carmen = -']);
    // Sin decirlo, se queda como estaba.
    assert.equal((await settings({ enabled: true, criteria: ['reason', ...DAYS], seniorityFirst: false, order: apart })).body.tiebreak, 'none');
    assert.equal((await tiebreak('otro', apart)).status, 400);

    await tiebreak('total', apart);
    for (const [who, day] of days) await put(who, day, null);
  });

  test('asuntos propios y vacaciones, por año natural; el resto, los 12 meses anteriores; y lo ve todo el grupo (R9c)', async () => {
    const brunoId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'bruno@example.com'`))[0]![0]!;
    const put = (userId: string, day: string, name: string | null) =>
      call('PUT', `/groups/${groupId}/roster/${userId}/${day}`, { cookie: ana, body: { shiftTypeIds: name ? [types[name]] : [] } });
    // Diciembre del año anterior: la formación de Carmen cuenta (12 meses); el asunto propio de Bruno, no (otro año).
    await put(carmenId, '2032-12-01', 'Formación');
    await put(brunoId, '2032-12-02', 'Asuntos propios');
    await ask(carmen, 'Asuntos propios', '2033-01-10'); // lunes
    await ask(bruno, 'Asuntos propios', '2033-01-10');
    const pending = (await call('GET', `/groups/${groupId}/requests`, { cookie: ana })).body.pending as
      { fullDays: { day: string; ranking?: { userName: string; wins: boolean; daysOff: number | null; taken: { count: number } | null }[] }[] }[];
    const d = pending.flatMap((r) => r.fullDays).find((f) => f.day === '2033-01-10');
    assert.deepEqual(d?.ranking?.map((r) => `${r.userName}${r.wins ? ' ✓' : ''} ${r.daysOff} ${r.taken?.count}`), ['Bruno ✓ 0 0', 'Carmen 1 1']);

    // Las normas las ve también quien no administra.
    const rules = (await call('GET', `/groups/${groupId}/requests`, { cookie: carmen })).body.rules;
    assert.equal(rules.dailyLimit, 1);
    assert.equal(rules.enabled, true);
    assert.equal(rules.tiebreak, 'total');
    assert.ok(Array.isArray(rules.order) && !rules.order.flat().includes('Vacaciones'));
    await put(carmenId, '2032-12-01', null);
    await put(brunoId, '2032-12-02', null);
  });
});

describe('Intercambio de turnos (R10)', () => {
  let carmen = '';
  let groupId = '';
  let carmenId = '';
  let brunoId = '';
  const types: Record<string, string> = {};
  const names: Record<string, string> = {};
  const set = async (userId: string, day: string, ...list: string[]) => {
    const res = await call('PUT', `/groups/${groupId}/roster/${userId}/${day}`, { cookie: ana, body: { shiftTypeIds: list.map((n) => types[n]) } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  /** Lo que tiene cada uno un día: «Carmen / Bruno». */
  const day = async (d: string) => {
    const rows = (await call('GET', `/groups/${groupId}/roster?from=${d}&to=${d}`, { cookie: ana })).body.assignments as
      { userId: string | null; shiftTypeId: string; source: string }[];
    const of = (id: string) => rows.filter((a) => a.userId === id).map((a) => names[a.shiftTypeId]).join('+') || '-';
    return `${of(carmenId)} / ${of(brunoId)}`;
  };
  const propose = (dayA: string, dayB: string, cookie = carmen, partnerId = brunoId) =>
    call('POST', `/groups/${groupId}/swaps`, { cookie, body: { partnerId, dayA, dayB } });
  const act = (id: string, action: string, cookie: string) => call('POST', `/groups/${groupId}/swaps/${id}/${action}`, { cookie, body: {} });
  const settings = (enabled: boolean, needsApproval: boolean) =>
    call('PUT', `/groups/${groupId}/swaps/settings`, { cookie: ana, body: { enabled, needsApproval } });

  before(async () => {
    carmen = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'carmen@example.com', password: 'contraseña-de-prueba' } })).cookie;
    groupId = (await call('POST', `/organizations/${orgA}/groups`, { cookie: ana, body: { name: 'Grupo con intercambios', iWork: false } })).body.id;
    for (const t of (await call('GET', `/groups/${groupId}/shift-types`, { cookie: ana })).body as { id: string; name: string }[]) {
      types[t.name] = t.id;
      names[t.id] = t.name;
    }
    const token = (await call('GET', `/groups/${groupId}/invitation`, { cookie: ana })).body.token as string;
    for (const cookie of [carmen, bruno]) {
      const requestId = (await call('POST', `/invitations/${token}/join`, { cookie })).body.requestId as string;
      await call('POST', `/groups/${groupId}/join-requests/${requestId}/approve`, { cookie: ana });
    }
    carmenId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'carmen@example.com'`))[0]![0]!;
    brunoId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'bruno@example.com'`))[0]![0]!;
  });

  test('apagados al principio; solo el administrador los activa', async () => {
    await set(carmenId, '2031-05-05', 'Mañana');
    await set(brunoId, '2031-05-05', 'Tarde');
    assert.equal((await propose('2031-05-05', '2031-05-05')).status, 409);
    assert.equal((await call('PUT', `/groups/${groupId}/swaps/settings`, { cookie: carmen, body: { enabled: true, needsApproval: false } })).status, 403);
    assert.equal((await call('GET', `/groups/${groupId}`, { cookie: carmen })).body.swapsEnabled, false);
    assert.deepEqual((await settings(true, true)).body, { enabled: true, needsApproval: true });
    assert.equal((await call('GET', `/groups/${groupId}`, { cookie: carmen })).body.swapsEnabled, true);
    const list = (await call('GET', `/groups/${groupId}/swaps`, { cookie: carmen })).body;
    assert.equal(list.canPropose, true);
    assert.deepEqual(list.partners, [{ id: brunoId, name: 'Bruno' }]);
  });

  test('un turno por otro el mismo día: acepta el compañero y después el administrador', async () => {
    const res = await propose('2031-05-05', '2031-05-05');
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal((await propose('2031-05-05', '2031-05-05')).status, 409); // ya propuesto
    const id = res.body.id as string;
    assert.equal((await act(id, 'accept', carmen)).status, 404); // solo el compañero
    assert.equal((await act(id, 'approve', ana)).status, 409); // aún no ha aceptado
    assert.deepEqual((await call('GET', `/groups/${groupId}/swaps`, { cookie: ana })).body.pending, []);
    assert.equal((await act(id, 'accept', bruno)).body.status, 'accepted');
    assert.equal(await day('2031-05-05'), 'Mañana / Tarde');
    assert.equal((await act(id, 'approve', bruno)).status, 404); // no es quien aprueba
    assert.equal((await call('GET', `/groups/${groupId}/swaps`, { cookie: ana })).body.pending[0].id, id);
    const done = await act(id, 'approve', ana);
    assert.equal(done.body.status, 'done', JSON.stringify(done.body));
    assert.equal(await day('2031-05-05'), 'Tarde / Mañana');
    assert.equal((await act(id, 'cancel', carmen)).status, 409);
  });

  test('un día por otro: cada uno hace el día del otro', async () => {
    await set(carmenId, '2031-05-10', 'Mañana'); // sábado de Carmen
    await set(brunoId, '2031-05-18', 'Noche'); // domingo de Bruno
    await settings(true, false); // basta con el compañero
    const id = (await propose('2031-05-10', '2031-05-18')).body.id as string;
    const done = await act(id, 'accept', bruno);
    assert.equal(done.body.status, 'done', JSON.stringify(done.body));
    assert.equal(await day('2031-05-10'), '- / Mañana');
    assert.equal(await day('2031-05-18'), 'Noche / -');
    // Los ciclos no lo pisan: cuenta como puesto a mano.
    assert.deepEqual(await sql(ownerUrl, `SELECT DISTINCT origin FROM roster_assignments WHERE group_id = '${groupId}' AND day = '2031-05-18'`), [['swap']]);
  });

  test('lo que no se puede proponer', async () => {
    await set(carmenId, '2031-06-02', 'Mañana');
    await set(brunoId, '2031-06-02', 'Mañana');
    assert.equal((await propose('2031-06-02', '2031-06-02')).status, 400); // los dos lo mismo
    assert.equal((await propose('2031-06-03', '2031-06-02')).status, 400); // ese día no trabajo
    assert.equal((await propose('2031-06-02', '2031-06-03')).status, 400); // ese día no trabaja
    assert.equal((await propose('2020-01-01', '2031-06-02')).status, 400);
    assert.equal((await propose('2031-06-02', '2031-06-02', carmen, carmenId)).status, 400); // conmigo
    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { collectiveRosterVisible: false } });
    assert.equal((await propose('2031-06-02', '2031-06-02')).status, 409); // cuadrante oculto
    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { collectiveRosterVisible: true } });
  });

  test('si el cuadrante cambia antes, ya no vale', async () => {
    await set(carmenId, '2031-06-10', 'Mañana');
    await set(brunoId, '2031-06-10', 'Tarde');
    const id = (await propose('2031-06-10', '2031-06-10')).body.id as string;
    await set(carmenId, '2031-06-10', 'Noche');
    const res = await act(id, 'accept', bruno);
    assert.equal(res.status, 409);
    assert.match(res.body.message, /ha cambiado/);
    assert.equal(await day('2031-06-10'), 'Noche / Tarde');
    assert.equal((await act(id, 'decline', bruno)).body.status, 'declined');
  });

  test('con vacaciones o baja no se cambia, y a quien propone no se le cuenta', async () => {
    await set(carmenId, '2031-06-20', 'Mañana');
    await set(brunoId, '2031-06-20', 'Baja médica');
    await set(brunoId, '2031-06-25', 'Tarde');
    const res = await propose('2031-06-20', '2031-06-25');
    assert.equal(res.status, 201); // Carmen lo ve como «Libre»
    assert.equal(res.body.partnerA, null);
    const no = await act(res.body.id, 'accept', bruno);
    assert.equal(no.status, 409);
    assert.match(no.body.message, /tienes vacaciones u otro permiso/);
    await set(carmenId, '2031-06-26', 'Vacaciones');
    await set(brunoId, '2031-06-26', 'Tarde');
    assert.equal((await propose('2031-06-20', '2031-06-26')).status, 400); // el suyo sí se le dice
  });

  test('retirar, rechazar y echarse atrás antes del visto bueno', async () => {
    await settings(true, true);
    await set(carmenId, '2031-07-01', 'Mañana');
    await set(brunoId, '2031-07-01', 'Tarde');
    let id = (await propose('2031-07-01', '2031-07-01')).body.id as string;
    assert.equal((await act(id, 'cancel', bruno)).status, 404);
    assert.equal((await act(id, 'cancel', carmen)).body.status, 'cancelled');
    id = (await propose('2031-07-01', '2031-07-01')).body.id as string;
    await act(id, 'accept', bruno);
    assert.equal((await act(id, 'decline', bruno)).body.status, 'declined');
    id = (await propose('2031-07-01', '2031-07-01')).body.id as string;
    await act(id, 'accept', bruno);
    assert.equal((await act(id, 'reject', ana)).body.status, 'rejected');
    assert.equal(await day('2031-07-01'), 'Mañana / Tarde');
  });

  test('nadie aprueba los suyos, y los de fuera no los ven', async () => {
    const id = (await propose('2031-07-01', '2031-07-01')).body.id as string;
    await act(id, 'accept', bruno);
    await call('PUT', `/groups/${groupId}/requests/delegation`, { cookie: ana, body: { enabled: true, delegateId: brunoId } });
    assert.equal((await act(id, 'approve', bruno)).status, 403);
    await settings(false, true);
    assert.equal((await act(id, 'approve', ana)).status, 409); // desactivados
    await settings(true, true);
    assert.equal((await act(id, 'approve', ana)).body.status, 'done');
  });

  test('en «mismo turno para todos» también funciona', async () => {
    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { rosterMode: 'shared' } });
    await call('PUT', `/groups/${groupId}/roster/plan/2031-08-01`, { cookie: ana, body: { shiftTypeIds: [types['Mañana']] } });
    await set(brunoId, '2031-08-01', 'Tarde');
    const id = (await propose('2031-08-01', '2031-08-01')).body.id as string;
    await act(id, 'accept', bruno);
    assert.equal((await act(id, 'approve', ana)).body.status, 'done');
    assert.equal(await day('2031-08-01'), 'Tarde / Mañana');
  });

  test('histórico: cada uno lo suyo, quien aprueba todo, con filtros (R11)', async () => {
    const history = (cookie: string, query = '') => call('GET', `/groups/${groupId}/history${query}`, { cookie });
    const kinds = (body: { entries: { kind: string }[] }) => body.entries.map((e) => e.kind);
    await call('PUT', `/groups/${groupId}/requests/delegation`, { cookie: ana, body: { enabled: false, delegateId: brunoId } });
    await call('PATCH', `/groups/${groupId}/shift-types/${types['Vacaciones']}`, { cookie: ana, body: { requestable: true } });
    const asked = await call('POST', `/groups/${groupId}/requests`, { cookie: carmen,
      body: { shiftTypeId: types['Vacaciones'], from: '2032-12-30', to: '2033-01-02' } });
    assert.equal(asked.status, 201, JSON.stringify(asked.body));
    await call('POST', `/groups/${groupId}/requests/${asked.body.id}/reject`, { cookie: ana, body: { note: 'No puede ser' } });

    // Carmen ve su solicitud (en los dos años que toca) y todos sus intercambios.
    const mine = (await history(carmen)).body;
    assert.equal(mine.canSeeAll, false);
    assert.deepEqual(mine.people, []);
    assert.deepEqual(mine.years, [2033, 2032, 2031]);
    assert.equal(mine.entries[0].request.resolutionNote, 'No puede ser');
    assert.equal(mine.hasMore, false);
    assert.ok(mine.entries.some((e: { swap?: { status: string } }) => e.swap?.status === 'cancelled'));
    for (const year of [2032, 2033]) assert.deepEqual(kinds((await history(carmen, `?year=${year}`)).body), ['request']);

    // Bruno no ve la de Carmen, ni pidiéndola.
    assert.ok(!kinds((await history(bruno)).body).includes('request'));
    assert.ok(!kinds((await history(bruno, `?userId=${carmenId}`)).body).includes('request'));

    // Ana ve todo, menos las propuestas entre compañeros que no le llegaron.
    const all = (await history(ana)).body;
    assert.equal(all.canSeeAll, true);
    assert.deepEqual(all.people.map((p: { name: string }) => p.name), ['Bruno', 'Carmen']);
    assert.ok(!all.entries.some((e: { swap?: { status: string } }) => ['proposed', 'declined', 'cancelled'].includes(e.swap?.status ?? '')));
    const rejected = (await history(ana, '?status=rejected')).body;
    assert.deepEqual(kinds(rejected).sort(), ['request', 'swap']);
    assert.ok(!kinds((await history(ana, `?userId=${brunoId}`)).body).includes('request'));
    assert.equal((await history(ana, '?offset=1')).body.entries.length, all.entries.length - 1);
    assert.equal((await history(ana, '?status=otro')).status, 400);
    assert.equal((await call('GET', `/groups/${groupId}/history`)).status, 401);
  });

  test('avisos en el móvil: lo que llega a la app, también al móvil, una vez (N2)', async () => {
    const token = 'ExponentPushToken[prueba-carmen-123]';
    assert.equal((await call('PUT', '/me/push-token', { cookie: carmen, body: { token } })).status, 204);
    assert.equal((await call('PUT', '/me/push-token', { body: { token } })).status, 401);
    const asked = await call('POST', `/groups/${groupId}/requests`, { cookie: carmen,
      body: { shiftTypeId: types['Vacaciones'], from: '2036-05-04', to: '2036-05-04' } });
    assert.equal(asked.status, 201, JSON.stringify(asked.body));
    await call('POST', `/groups/${groupId}/requests/${asked.body.id}/approve`, { cookie: ana, body: {} });
    const push = app.get(PushService);
    const sent: PushMessage[] = [];
    const record = async (messages: PushMessage[]) => { sent.push(...messages); return messages.map(() => ({ ok: true as const })); };
    // Con medio minuto de calma: recién creado, todavía no se manda.
    await push.flush(record);
    assert.ok(!sent.some((m) => m.to === token && m.body.includes('04/05/2036')));
    await sql(ownerUrl, `UPDATE notifications SET created_at = now() - interval '1 minute' WHERE pushed_at IS NULL`);
    await push.flush(record);
    const mine = sent.filter((m) => m.to === token && m.body === 'Te han aprobado Vacaciones el 04/05/2036.');
    assert.equal(mine.length, 1, JSON.stringify(sent));
    assert.deepEqual(mine[0]!.data, { groupId, link: 'solicitudes', day: null });
    // Ya mandado: no se repite.
    assert.equal(await push.flush(async () => { throw new Error('no debería mandar nada'); }), 0);
    // Un móvil que el servicio da por desaparecido se olvida.
    await call('POST', `/groups/${groupId}/requests/${(await call('POST', `/groups/${groupId}/requests`, { cookie: carmen,
      body: { shiftTypeId: types['Vacaciones'], from: '2036-06-01', to: '2036-06-01' } })).body.id}/reject`, { cookie: ana, body: {} });
    await sql(ownerUrl, `UPDATE notifications SET created_at = now() - interval '1 minute' WHERE pushed_at IS NULL`);
    await push.flush(async (messages) => messages.map(() => ({ ok: false as const, deviceGone: true })));
    assert.equal((await sql(ownerUrl, `SELECT count(*) FROM push_tokens WHERE token = '${token}'`))[0]![0], '0');
    // Al cerrar sesión se quita.
    await call('PUT', '/me/push-token', { cookie: carmen, body: { token } });
    assert.equal((await call('DELETE', '/me/push-token', { cookie: carmen, body: { token } })).status, 204);
    assert.equal((await sql(ownerUrl, `SELECT count(*) FROM push_tokens WHERE token = '${token}'`))[0]![0], '0');
  });

  test('funciones del grupo: apagar pedir días, intercambios y saldos (A11)', async () => {
    const settings = (body: object, cookie = ana) => call('PATCH', `/groups/${groupId}/settings`, { cookie, body });
    assert.equal((await settings({ requestsEnabled: false }, carmen)).status, 403);
    const off = await settings({ requestsEnabled: false, swapsEnabled: false, balancesEnabled: false });
    assert.equal(off.status, 200, JSON.stringify(off.body));
    assert.deepEqual([off.body.requestsEnabled, off.body.swapsEnabled, off.body.balancesEnabled], [false, false, false]);
    const group = (await call('GET', `/groups/${groupId}`, { cookie: carmen })).body;
    assert.deepEqual([group.requestsEnabled, group.swapsEnabled, group.balancesEnabled, group.permissions.createRequest], [false, false, false, false]);
    // No se pueden pedir días; los saldos solo los ve quien administra.
    const asked = await call('POST', `/groups/${groupId}/requests`, { cookie: carmen,
      body: { shiftTypeId: types['Vacaciones'], from: '2037-02-02', to: '2037-02-02' } });
    assert.equal(asked.status, 409, JSON.stringify(asked.body));
    assert.match(asked.body.message, /no se piden días libres/);
    assert.equal((await call('GET', `/groups/${groupId}/balances?year=2037`, { cookie: carmen })).status, 403);
    assert.equal((await call('GET', `/groups/${groupId}/balances?year=2037`, { cookie: ana })).status, 200);
    // Se vuelven a encender.
    await settings({ requestsEnabled: true, balancesEnabled: true });
    assert.equal((await call('GET', `/groups/${groupId}/balances?year=2037`, { cookie: carmen })).status, 200);
    assert.equal((await call('GET', `/groups/${groupId}`, { cookie: carmen })).body.permissions.createRequest, true);
  });

  test('comparativa entre empleados: permisos del cuadrante, pendientes, ficticios y reparto (R11b, R11c)', async () => {
    const compare = (cookie: string, year: number) => call('GET', `/groups/${groupId}/history/compare?year=${year}`, { cookie });
    const find = async (year: number, key: string) => {
      const res = await compare(ana, year);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      return res.body.people.find((p: { key: string }) => p.key === key);
    };
    // Cruza de año: en 2034 cuentan 2 días (30 y 31 de diciembre).
    const asked = await call('POST', `/groups/${groupId}/requests`, { cookie: carmen,
      body: { shiftTypeId: types['Vacaciones'], from: '2034-12-30', to: '2035-01-01' } });
    assert.equal(asked.status, 201, JSON.stringify(asked.body));
    assert.deepEqual((await find(2034, `u:${carmenId}`)).items, [{ shiftTypeId: types['Vacaciones'], approved: 0, pending: 2 }]);
    // Aprobada, cuenta lo que hay en el cuadrante.
    await call('POST', `/groups/${groupId}/requests/${asked.body.id}/approve`, { cookie: ana, body: {} });
    assert.deepEqual((await find(2034, `u:${carmenId}`)).items, [{ shiftTypeId: types['Vacaciones'], approved: 2, pending: 0 }]);
    assert.deepEqual((await find(2035, `u:${carmenId}`)).items, [{ shiftTypeId: types['Vacaciones'], approved: 1, pending: 0 }]);
    // 30 y 31/12/2034 son sábado y domingo: dos días de fin de semana librados (con la cuenta del histórico).
    assert.equal((await find(2034, `u:${carmenId}`)).daysOff.weekend, 2);
    // Los ficticios salen, con lo que se les pone a mano.
    const ph = (await call('POST', `/groups/${groupId}/roster/placeholders`, { cookie: ana, body: { name: 'Ficticio comparativa' } })).body.id as string;
    await call('PUT', `/groups/${groupId}/roster/placeholders/${ph}/2034-03-06`, { cookie: ana, body: { shiftTypeIds: [types['Vacaciones']] } });
    const fake = await find(2034, `p:${ph}`);
    assert.equal(fake.placeholder, true);
    assert.deepEqual(fake.items, [{ shiftTypeId: types['Vacaciones'], approved: 1, pending: 0 }]);
    // Salen también quienes no tienen nada.
    assert.ok((await find(2034, `u:${brunoId}`)));
    // La comparativa es de quien administra el grupo.
    assert.equal((await call('GET', `/groups/${groupId}/history`, { cookie: ana })).body.canCompare, true);
    assert.equal((await call('GET', `/groups/${groupId}/history`, { cookie: carmen })).body.canCompare, false);
    assert.equal((await compare(bruno, 2034)).status, 403);
    assert.equal((await compare(carmen, 2034)).status, 403);
    await call('PATCH', `/groups/${groupId}/roster/placeholders/${ph}`, { cookie: ana, body: { archived: true } });
  });
});

describe('Avisos (N1)', () => {
  let carmen = '';
  let groupId = '';
  let carmenId = '';
  let brunoId = '';
  const types: Record<string, string> = {};
  const set = (userId: string, day: string, ...list: string[]) =>
    call('PUT', `/groups/${groupId}/roster/${userId}/${day}`, { cookie: ana, body: { shiftTypeIds: list.map((n) => types[n]) } });
  /** Avisos sin leer de esta persona en este grupo, y los marca como leídos. */
  const unread = async (cookie: string) => {
    const items = ((await call('GET', '/notifications', { cookie })).body.items as { groupId: string; read: boolean; kind: string; body: string }[])
      .filter((n) => n.groupId === groupId && !n.read);
    await call('POST', '/notifications/read', { cookie, body: {} });
    return items.map((n) => `${n.kind}: ${n.body}`);
  };

  before(async () => {
    carmen = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'carmen@example.com', password: 'contraseña-de-prueba' } })).cookie;
    groupId = (await call('POST', `/organizations/${orgA}/groups`, { cookie: ana, body: { name: 'Grupo con avisos', iWork: false } })).body.id;
    for (const t of (await call('GET', `/groups/${groupId}/shift-types`, { cookie: ana })).body as { id: string; name: string }[]) types[t.name] = t.id;
    const token = (await call('GET', `/groups/${groupId}/invitation`, { cookie: ana })).body.token as string;
    for (const cookie of [carmen, bruno]) {
      const requestId = (await call('POST', `/invitations/${token}/join`, { cookie })).body.requestId as string;
      await call('POST', `/groups/${groupId}/join-requests/${requestId}/approve`, { cookie: ana });
    }
    carmenId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'carmen@example.com'`))[0]![0]!;
    brunoId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'bruno@example.com'`))[0]![0]!;
    for (const cookie of [ana, carmen, bruno]) await unread(cookie);
  });

  test('cambios del cuadrante: juntos en un aviso, solo al afectado y no los pasados', async () => {
    await set(carmenId, '2031-09-01', 'Mañana');
    await set(carmenId, '2031-09-03', 'Tarde');
    await set(carmenId, '2020-01-01', 'Tarde');
    assert.deepEqual(await unread(carmen), ['roster: Han cambiado tus turnos de 2 días, entre el 01/09/2031 y el 03/09/2031.']);
    assert.deepEqual(await unread(bruno), []);
    assert.deepEqual(await unread(ana), []);
    await set(carmenId, '2031-09-01');
    assert.deepEqual(await unread(carmen), ['roster: Han cambiado tus turnos del 01/09/2031.']);
  });

  test('«mismo turno para todos»: el turno del grupo avisa a quien no tiene uno propio', async () => {
    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { rosterMode: 'shared' } });
    await set(brunoId, '2031-09-10', 'Noche');
    await unread(bruno);
    await call('PUT', `/groups/${groupId}/roster/plan/2031-09-10`, { cookie: ana, body: { shiftTypeIds: [types['Mañana']] } });
    assert.deepEqual(await unread(carmen), ['roster: Han cambiado tus turnos del 10/09/2031.']);
    assert.deepEqual(await unread(bruno), []);
    await call('PATCH', `/groups/${groupId}/settings`, { cookie: ana, body: { rosterMode: 'individual' } });
  });

  test('solicitud resuelta: un aviso, sin otro de cuadrante', async () => {
    await call('PATCH', `/groups/${groupId}/shift-types/${types['Vacaciones']}`, { cookie: ana, body: { requestable: true } });
    const ask = async (from: string, to: string) =>
      (await call('POST', `/groups/${groupId}/requests`, { cookie: carmen, body: { shiftTypeId: types['Vacaciones'], from, to } })).body.id as string;
    let id = await ask('2031-10-01', '2031-10-03');
    // A quien aprueba le llega la solicitud nueva (N1b); a quien la pide, no.
    assert.deepEqual(await unread(ana), ['request: Carmen ha pedido Vacaciones del 01/10/2031 al 03/10/2031. Está pendiente de aprobar.']);
    await call('POST', `/groups/${groupId}/requests/${id}/approve`, { cookie: ana, body: {} });
    assert.deepEqual(await unread(carmen), ['request: Te han aprobado Vacaciones del 01/10/2031 al 03/10/2031.']);
    id = await ask('2031-10-20', '2031-10-20');
    await call('POST', `/groups/${groupId}/requests/${id}/reject`, { cookie: ana, body: { note: 'Falta gente' } });
    assert.deepEqual(await unread(carmen), ['request: Te han rechazado Vacaciones el 20/10/2031: «Falta gente».']);
    // Resuelta, el aviso de «pendiente» se da por leído: no queda nada por hacer.
    assert.deepEqual(await unread(ana), []);
    id = await ask('2031-10-25', '2031-10-25');
    await call('POST', `/groups/${groupId}/requests/${id}/cancel`, { cookie: carmen, body: {} });
    assert.deepEqual(await unread(ana), []);
    assert.deepEqual(await unread(carmen), []);
  });

  test('intercambios: a quien le toca, en cada paso, sin avisos de cuadrante', async () => {
    await call('PUT', `/groups/${groupId}/swaps/settings`, { cookie: ana, body: { enabled: true, needsApproval: true } });
    await set(carmenId, '2031-11-05', 'Mañana');
    await set(brunoId, '2031-11-05', 'Tarde');
    await unread(carmen);
    await unread(bruno);
    const propose = async () => (await call('POST', `/groups/${groupId}/swaps`,
      { cookie: carmen, body: { partnerId: brunoId, dayA: '2031-11-05', dayB: '2031-11-05' } })).body.id as string;
    const act = (id: string, action: string, cookie: string) => call('POST', `/groups/${groupId}/swaps/${id}/${action}`, { cookie, body: {} });
    let id = await propose();
    assert.deepEqual(await unread(bruno), ['swap: Carmen te propone un intercambio de turno del 05/11/2031.']);
    await act(id, 'accept', bruno);
    assert.deepEqual(await unread(carmen), ['swap: Bruno ha aceptado tu intercambio del 05/11/2031. Falta que lo apruebe un administrador.']);
    assert.equal((await act(id, 'approve', ana)).body.status, 'done');
    assert.deepEqual(await unread(carmen), ['swap: Han aprobado tu intercambio con Bruno del 05/11/2031. Ya está en el cuadrante.']);
    assert.deepEqual(await unread(bruno), ['swap: Han aprobado tu intercambio con Carmen del 05/11/2031. Ya está en el cuadrante.']);
    id = await propose();
    await act(id, 'cancel', carmen);
    assert.deepEqual(await unread(bruno), ['swap: Carmen te propone un intercambio de turno del 05/11/2031.',
      'swap: Carmen ha retirado el intercambio del 05/11/2031 que te propuso.'].reverse());
    assert.deepEqual(await unread(carmen), []);
  });

  test('cada uno solo ve y marca los suyos; borrar el grupo no falla', async () => {
    await set(carmenId, '2031-12-01', 'Mañana');
    const mine = (await call('GET', '/notifications', { cookie: carmen })).body;
    assert.equal(mine.unread, 1);
    await call('POST', '/notifications/read', { cookie: bruno, body: { ids: [mine.items[0].id] } });
    assert.equal((await call('GET', '/notifications', { cookie: carmen })).body.unread, 1);
    assert.ok(!(await call('GET', '/notifications', { cookie: bruno })).body.items.some((n: { id: string }) => n.id === mine.items[0].id));
    const read = await call('POST', '/notifications/read', { cookie: carmen, body: { ids: [mine.items[0].id] } });
    assert.equal(read.body.unread, 0);
    assert.equal((await call('GET', '/notifications')).status, 401);
    assert.equal((await call('DELETE', `/groups/${groupId}`, { cookie: ana })).status, 200);
    assert.ok(!(await call('GET', '/notifications', { cookie: carmen })).body.items.some((n: { groupId: string }) => n.groupId === groupId));
  });
});

describe('Perfil y fotos (U1, U2)', () => {
  let carmen = '';
  let groupId = '';
  let carmenId = '';
  const photo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]).toString('base64');

  before(async () => {
    carmen = (await call('POST', '/api/auth/sign-in/email', { body: { email: 'carmen@example.com', password: 'contraseña-de-prueba' } })).cookie;
    groupId = (await call('POST', `/organizations/${orgA}/groups`, { cookie: ana, body: { name: 'Grupo con perfiles', iWork: false } })).body.id;
    const token = (await call('GET', `/groups/${groupId}/invitation`, { cookie: ana })).body.token as string;
    for (const cookie of [carmen, bruno]) {
      const requestId = (await call('POST', `/invitations/${token}/join`, { cookie })).body.requestId as string;
      await call('POST', `/groups/${groupId}/join-requests/${requestId}/approve`, { cookie: ana });
    }
    carmenId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'carmen@example.com'`))[0]![0]!;
  });

  test('cada uno edita su perfil y su foto', async () => {
    const empty = (await call('GET', '/me/profile', { cookie: carmen })).body;
    assert.deepEqual({ ...empty, id: undefined }, { id: undefined, name: 'Carmen', email: 'carmen@example.com', position: null, badgeNumber: null, startDate: null, photo: null });
    const saved = await call('PUT', '/me/profile', { cookie: carmen,
      body: { name: 'Carmen Ruiz', position: 'Enfermera', badgeNumber: ' 12345 ', startDate: '2015-03-01' } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.badgeNumber, '12345');
    assert.equal((await call('GET', '/me', { cookie: carmen })).body.name, 'Carmen Ruiz');
    assert.equal((await call('PUT', '/me/profile', { cookie: carmen, body: { name: '' } })).status, 400);
    const withPhoto = await call('PUT', '/me/photo', { cookie: carmen, body: { image: photo } });
    assert.equal(withPhoto.body.photo, `data:image/jpeg;base64,${photo}`);
    assert.equal((await call('GET', '/me', { cookie: carmen })).body.photo, withPhoto.body.photo);
    assert.equal((await call('PUT', '/me/photo', { cookie: carmen, body: { image: Buffer.alloc(300, 1).toString('base64') } })).status, 400);
    // Fotos de hasta 300 KB: el cuerpo de la petición lo admite.
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(290_000, 1)]).toString('base64');
    assert.equal((await call('PUT', '/me/photo', { cookie: carmen, body: { image: big } })).status, 200);
    await call('PUT', '/me/photo', { cookie: carmen, body: { image: photo } });
  });

  test('el perfil de otro solo lo ve quien lo administra', async () => {
    const path = `/groups/${groupId}/members/${carmenId}/profile`;
    const seen = (await call('GET', path, { cookie: ana })).body;
    assert.equal(seen.position, 'Enfermera');
    assert.equal(seen.photo, `data:image/jpeg;base64,${photo}`);
    assert.equal((await call('GET', path, { cookie: bruno })).status, 404);
    assert.equal((await call('GET', path, { cookie: carmen })).status, 200);
  });

  test('la fecha de ingreso cuenta para la antigüedad si el administrador no pone otra', async () => {
    const people = (await call('GET', `/groups/${groupId}/allocation`, { cookie: ana })).body.people as { name: string; profileDate: string | null }[];
    assert.equal(people.find((p) => p.name === 'Carmen Ruiz')?.profileDate, '2015-03-01');
  });

  test('foto de la organización: la pone su administrador y la ven los miembros', async () => {
    assert.equal((await call('PUT', `/organizations/${orgA}/photo`, { cookie: carmen, body: { image: photo } })).status, 403);
    assert.equal((await call('PUT', `/organizations/${orgA}/photo`, { cookie: ana, body: { image: photo } })).status, 200);
    const mine = (await call('GET', '/me', { cookie: carmen })).body.organizations as { id: string; photo: string | null }[];
    assert.equal(mine.find((o) => o.id === orgA)?.photo, `data:image/jpeg;base64,${photo}`);
    assert.equal((await call('GET', `/groups/${groupId}`, { cookie: carmen })).body.organizationPhoto, `data:image/jpeg;base64,${photo}`);
    assert.equal((await call('DELETE', `/organizations/${orgA}/photo`, { cookie: ana })).status, 200);
    assert.equal((await call('GET', `/groups/${groupId}`, { cookie: carmen })).body.organizationPhoto, null);
    await call('PUT', '/me/profile', { cookie: carmen, body: { name: 'Carmen' } });
  });
});

describe('Borrar la cuenta y nombrar administradores (A7, A8)', () => {
  let olga = '';
  let pablo = '';
  let org = '';
  let groupId = '';
  let olgaId = '';
  let pabloId = '';
  const photo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]).toString('base64');
  const admin = (userId: string, value: boolean, cookie: string) =>
    call('PUT', `/organizations/${org}/admins/${userId}`, { cookie, body: { admin: value } });

  before(async () => {
    olga = await signUp('olga@example.com', 'Olga');
    pablo = await signUp('pablo@example.com', 'Pablo');
    org = (await call('POST', '/organizations', { cookie: olga, body: { name: 'Centro de Olga' } })).body.id;
    groupId = (await call('POST', `/organizations/${org}/groups`, { cookie: olga, body: { name: 'Grupo de Olga', iWork: false } })).body.id;
    const token = (await call('GET', `/groups/${groupId}/invitation`, { cookie: olga })).body.token as string;
    for (const cookie of [olga, pablo]) {
      const requestId = (await call('POST', `/invitations/${token}/join`, { cookie })).body.requestId as string;
      await call('POST', `/groups/${groupId}/join-requests/${requestId}/approve`, { cookie: olga });
    }
    olgaId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'olga@example.com'`))[0]![0]!;
    pabloId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'pablo@example.com'`))[0]![0]!;
  });

  test('el único administrador no puede borrar su cuenta', async () => {
    const res = await call('DELETE', '/me', { cookie: olga });
    assert.equal(res.status, 409);
    assert.match(res.body.message, /único administrador de «Centro de Olga»/);
    assert.equal((await call('GET', '/me', { cookie: olga })).status, 200);
  });

  test('un administrador nombra a otro; siempre queda uno', async () => {
    assert.notEqual((await admin(olgaId, false, pablo)).status, 200);
    assert.notEqual((await admin(pabloId, true, bruno)).status, 200);
    assert.equal((await admin(olgaId, false, olga)).status, 409);
    const profile = `/groups/${groupId}/members/${pabloId}/profile`;
    assert.equal((await call('GET', profile, { cookie: olga })).body.orgAdmin, false);
    assert.equal((await admin(pabloId, true, olga)).status, 200);
    assert.equal((await call('GET', profile, { cookie: olga })).body.orgAdmin, true);
    assert.equal((await call('GET', profile, { cookie: olga })).body.canManageOrganization, true);
    const removed = await admin(olgaId, false, pablo);
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.equal((await admin(pabloId, false, pablo)).status, 409);
    assert.equal((await admin(olgaId, true, pablo)).status, 200);
    // Bruno no está en esta organización.
    const brunoId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'bruno@example.com'`))[0]![0]!;
    assert.equal((await admin(brunoId, true, olga)).status, 404);
  });

  test('al borrar la cuenta se van los datos personales y lo del grupo queda sin nombre', async () => {
    const typesRes = await call('GET', `/groups/${groupId}/shift-types`, { cookie: olga });
    assert.equal(typesRes.status, 200, JSON.stringify(typesRes.body));
    const types = typesRes.body as { id: string; name: string }[];
    const morning = types.find((t) => t.name === 'Mañana')!.id;
    assert.equal((await call('PUT', `/groups/${groupId}/roster/${pabloId}/2031-06-02`, { cookie: olga, body: { shiftTypeIds: [morning] } })).status, 200);
    await call('PUT', '/me/profile', { cookie: pablo, body: { name: 'Pablo Gil', position: 'Celador', badgeNumber: '999' } });
    await call('PUT', '/me/photo', { cookie: pablo, body: { image: photo } });

    assert.equal((await call('DELETE', '/me', { cookie: pablo })).status, 204);
    // La sesión ya no vale y no se puede volver a entrar.
    assert.equal((await call('GET', '/me', { cookie: pablo })).status, 401);
    const again = await call('POST', '/api/auth/sign-in/email', { body: { email: 'pablo@example.com', password: 'contraseña-de-prueba' } });
    assert.notEqual(again.status, 200);

    const [user] = await sql(ownerUrl, `SELECT display_name, email, image FROM users WHERE id = '${pabloId}'`);
    assert.deepEqual(user, ['Persona eliminada', `eliminada-${pabloId}@turnos.invalid`, null]);
    for (const table of ['profiles', 'user_photos', 'notifications', 'auth_sessions', 'auth_accounts']) {
      assert.equal((await sql(ownerUrl, `SELECT count(*) FROM ${table} WHERE user_id = '${pabloId}'`))[0]![0], '0', table);
    }
    // Ya no es administrador ni está en el grupo, pero su día sigue en el cuadrante.
    assert.equal((await sql(ownerUrl, `SELECT role FROM organization_memberships WHERE user_id = '${pabloId}'`))[0]![0], 'member');
    const members = (await call('GET', `/groups/${groupId}/members`, { cookie: olga })).body as { id: string }[];
    assert.ok(!members.some((m) => m.id === pabloId));
    const roster = (await call('GET', `/groups/${groupId}/roster?from=2031-06-02&to=2031-06-02`, { cookie: olga })).body.assignments as { userId: string }[];
    assert.ok(roster.some((a) => a.userId === pabloId));

    // El correo queda libre para una cuenta nueva.
    await signUp('pablo@example.com', 'Pablo');
    // Olga vuelve a ser la única administradora: ahora no puede borrar la suya.
    assert.equal((await call('DELETE', '/me', { cookie: olga })).status, 409);
  });
});

describe('Quitar a una persona del grupo (A9)', () => {
  let raquel = '';
  let sergio = '';
  let teresa = '';
  let groupId = '';
  let org = '';
  let token = '';
  const ids: Record<string, string> = {};
  const join = async (cookie: string) => {
    const requestId = (await call('POST', `/invitations/${token}/join`, { cookie })).body.requestId as string;
    const res = await call('POST', `/groups/${groupId}/join-requests/${requestId}/approve`, { cookie: raquel });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  const remove = (userId: string, cookie: string) => call('DELETE', `/groups/${groupId}/members/${userId}`, { cookie });

  before(async () => {
    raquel = await signUp('raquel@example.com', 'Raquel');
    sergio = await signUp('sergio@example.com', 'Sergio');
    teresa = await signUp('teresa@example.com', 'Teresa');
    org = (await call('POST', '/organizations', { cookie: raquel, body: { name: 'Centro de Raquel' } })).body.id;
    groupId = (await call('POST', `/organizations/${org}/groups`, { cookie: raquel, body: { name: 'Grupo de Raquel', iWork: false } })).body.id;
    token = (await call('GET', `/groups/${groupId}/invitation`, { cookie: raquel })).body.token as string;
    for (const cookie of [raquel, sergio, teresa]) await join(cookie);
    for (const name of ['raquel', 'sergio', 'teresa']) {
      ids[name] = (await sql(ownerUrl, `SELECT id FROM users WHERE email = '${name}@example.com'`))[0]![0]!;
    }
  });

  test('solo un administrador, y nadie se quita a sí mismo', async () => {
    assert.equal((await remove(ids.teresa!, sergio)).status, 403);
    assert.equal((await remove(ids.raquel!, raquel)).status, 409);
    const profile = (cookie: string, who: string) => call('GET', `/groups/${groupId}/members/${ids[who]}/profile`, { cookie });
    assert.equal((await profile(raquel, 'sergio')).body.canRemove, true);
    assert.equal((await profile(raquel, 'raquel')).body.canRemove, false);
    // Un administrador del grupo no quita a uno de la organización.
    await sql(ownerUrl, `UPDATE group_memberships SET role = 'admin' WHERE group_id = '${groupId}' AND user_id = '${ids.teresa}'`);
    assert.equal((await profile(teresa, 'raquel')).body.canRemove, false);
    assert.equal((await remove(ids.raquel!, teresa)).status, 403);
    assert.equal((await profile(teresa, 'sergio')).body.canRemove, true);
  });

  test('deja de ver el grupo; lo hecho se queda y puede volver', async () => {
    const types = (await call('GET', `/groups/${groupId}/shift-types`, { cookie: raquel })).body as { id: string; name: string }[];
    const morning = types.find((t) => t.name === 'Mañana')!.id;
    assert.equal((await call('PUT', `/groups/${groupId}/roster/${ids.sergio}/2031-07-01`, { cookie: raquel, body: { shiftTypeIds: [morning] } })).status, 200);

    assert.equal((await remove(ids.sergio!, teresa)).status, 200);
    assert.equal((await remove(ids.sergio!, teresa)).status, 404);
    assert.equal((await call('GET', `/groups/${groupId}/roster?from=2031-07-01&to=2031-07-01`, { cookie: sergio })).status, 403);
    const orgs = (await call('GET', '/me', { cookie: sergio })).body.organizations as { id: string }[];
    assert.ok(!orgs.some((o) => o.id === org), 'ya no ve la organización');
    const members = (await call('GET', `/groups/${groupId}/members`, { cookie: raquel })).body as { id: string }[];
    assert.ok(!members.some((m) => m.id === ids.sergio));
    const roster = (await call('GET', `/groups/${groupId}/roster?from=2031-07-01&to=2031-07-01`, { cookie: raquel })).body.assignments as { userId: string }[];
    assert.ok(roster.some((a) => a.userId === ids.sergio), 'su día sigue en el cuadrante');

    await join(sergio);
    assert.ok(((await call('GET', '/me', { cookie: sergio })).body.organizations as { id: string }[]).some((o) => o.id === org));
  });
});

describe('Organizador y trabajador, o solo organizador (A10)', () => {
  let uxia = '';
  let victor = '';
  let groupId = '';
  let org = '';
  let uxiaId = '';

  before(async () => {
    uxia = await signUp('uxia@example.com', 'Uxía');
    victor = await signUp('victor@example.com', 'Víctor');
    org = (await call('POST', '/organizations', { cookie: uxia, body: { name: 'Centro de Uxía' } })).body.id;
    groupId = (await call('POST', `/organizations/${org}/groups`, { cookie: uxia, body: { name: 'Grupo de Uxía' } })).body.id;
    const token = (await call('GET', `/groups/${groupId}/invitation`, { cookie: uxia })).body.token as string;
    const requestId = (await call('POST', `/invitations/${token}/join`, { cookie: victor })).body.requestId as string;
    await call('POST', `/groups/${groupId}/join-requests/${requestId}/approve`, { cookie: uxia });
    uxiaId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'uxia@example.com'`))[0]![0]!;
  });

  const people = async () => ((await call('GET', `/groups/${groupId}/roster?from=2031-08-01&to=2031-08-01`, { cookie: uxia })).body.members as { name: string }[])
    .map((m) => m.name);

  test('quien crea el grupo, por norma general, también trabaja en él', async () => {
    const group = (await call('GET', `/groups/${groupId}`, { cookie: uxia })).body;
    assert.equal(group.myRole, 'admin');
    assert.equal(group.iWork, true);
    assert.equal(group.permissions.createRequest, true);
    assert.deepEqual(await people(), ['Uxía', 'Víctor']);
  });

  test('si solo organiza, deja de salir en el cuadrante pero sigue administrando', async () => {
    assert.equal((await call('PUT', `/groups/${groupId}/me/works`, { cookie: victor, body: { works: false } })).status, 403);
    const res = await call('PUT', `/groups/${groupId}/me/works`, { cookie: uxia, body: { works: false } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.iWork, false);
    assert.equal(res.body.permissions.configure, true);
    assert.equal(res.body.permissions.createRequest, false);
    assert.deepEqual(await people(), ['Víctor']);
    await call('PUT', `/groups/${groupId}/swaps/settings`, { cookie: uxia, body: { enabled: true, needsApproval: false } });
    const swaps = (await call('GET', `/groups/${groupId}/swaps`, { cookie: victor })).body;
    assert.equal(swaps.canPropose, true);
    assert.deepEqual(swaps.partners, []);
    assert.equal((await call('GET', `/groups/${groupId}/swaps`, { cookie: uxia })).body.canPropose, false);
    assert.equal((await call('PUT', `/groups/${groupId}/me/works`, { cookie: uxia, body: { works: true } })).body.iWork, true);
    assert.deepEqual(await people(), ['Uxía', 'Víctor']);
  });

  test('el administrador de la organización que no estaba puede entrar a trabajar', async () => {
    const other = (await call('POST', `/organizations/${org}/groups`, { cookie: uxia, body: { name: 'Solo organizo', iWork: false } })).body.id;
    const before = (await call('GET', `/groups/${other}`, { cookie: uxia })).body;
    assert.deepEqual([before.myRole, before.iWork, before.myOrganizationAdmin], [null, false, true]);
    const after = (await call('PUT', `/groups/${other}/me/works`, { cookie: uxia, body: { works: true } })).body;
    assert.deepEqual([after.myRole, after.iWork], ['admin', true]);
  });
});

describe('Histórico de una persona', () => {
  let wanda = '';
  let xavi = '';
  let groupId = '';
  let wandaId = '';
  let xaviId = '';
  const types: Record<string, string> = {};

  before(async () => {
    wanda = await signUp('wanda@example.com', 'Wanda');
    xavi = await signUp('xavi@example.com', 'Xavi');
    const org = (await call('POST', '/organizations', { cookie: wanda, body: { name: 'Centro de Wanda' } })).body.id;
    groupId = (await call('POST', `/organizations/${org}/groups`, { cookie: wanda, body: { name: 'Grupo de Wanda' } })).body.id;
    const token = (await call('GET', `/groups/${groupId}/invitation`, { cookie: wanda })).body.token as string;
    const requestId = (await call('POST', `/invitations/${token}/join`, { cookie: xavi })).body.requestId as string;
    await call('POST', `/groups/${groupId}/join-requests/${requestId}/approve`, { cookie: wanda });
    for (const t of (await call('GET', `/groups/${groupId}/shift-types`, { cookie: wanda })).body as { id: string; name: string }[]) types[t.name] = t.id;
    wandaId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'wanda@example.com'`))[0]![0]!;
    xaviId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'xavi@example.com'`))[0]![0]!;
    const put = (day: string, name: string) =>
      call('PUT', `/groups/${groupId}/roster/${xaviId}/${day}`, { cookie: wanda, body: { shiftTypeIds: [types[name]] } });
    await put('2031-03-04', 'Noche'); await put('2031-03-04', 'Vacaciones'); // noche entre semana
    await put('2031-03-08', 'Noche'); await put('2031-03-08', 'Asuntos propios'); // noche de sábado
    await put('2031-03-15', 'Vacaciones'); // sábado
    await put('2031-03-18', 'Vacaciones'); // martes
    await put('2031-03-20', 'Libre'); // no es un día librado
    await put('2031-03-01', 'Noche'); await put('2031-03-01', 'Libre'); // sábado de noche marcado libre: tampoco
    await put('2031-03-02', 'Saliente'); // domingo saliente: tampoco
    await put('2031-03-21', 'Baja médica'); // la salud no cuenta como librado, pero sí en su permiso
    await put('2030-12-31', 'Vacaciones'); // otro año
  });

  const summary = (cookie: string, userId: string, year = 2031) =>
    call('GET', `/groups/${groupId}/members/${userId}/summary?year=${year}`, { cookie });

  test('cuenta las noches, las noches de fin de semana, los fines de semana y cada permiso', async () => {
    const res = await summary(wanda, xaviId);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.name, 'Xavi');
    assert.deepEqual(res.body.daysOff, { night: 1, weekendNight: 1, weekend: 1, other: 1 });
    const byName = Object.fromEntries(Object.entries(types).map(([name, id]) => [id, name]));
    assert.deepEqual(Object.fromEntries((res.body.permissions as { shiftTypeId: string; days: number }[]).map((p) => [byName[p.shiftTypeId], p.days])),
      { 'Vacaciones': 3, 'Asuntos propios': 1, 'Baja médica': 1 });
    assert.deepEqual((await summary(wanda, xaviId, 2030)).body.daysOff, { night: 0, weekendNight: 0, weekend: 0, other: 1 });
  });

  test('cada trabajador solo ve el suyo; quien administra, el de todos', async () => {
    assert.equal((await summary(xavi, xaviId)).status, 200);
    assert.equal((await summary(xavi, wandaId)).status, 404);
    assert.equal((await summary(wanda, wandaId)).status, 200);
    assert.equal((await summary(bruno, xaviId)).status, 404);
  });

  test('quien administra ve también el de los empleados ficticios', async () => {
    const ph = (await call('POST', `/groups/${groupId}/roster/placeholders`, { cookie: wanda, body: { name: 'Ficticio' } })).body.id as string;
    const put = (day: string, name: string) =>
      call('PUT', `/groups/${groupId}/roster/placeholders/${ph}/${day}`, { cookie: wanda, body: { shiftTypeIds: [types[name]] } });
    await put('2031-03-08', 'Noche'); await put('2031-03-08', 'Vacaciones'); // noche de sábado
    await put('2031-03-18', 'Asuntos propios'); // martes
    const res = await call('GET', `/groups/${groupId}/placeholders/${ph}/summary?year=2031`, { cookie: wanda });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.name, 'Ficticio');
    assert.deepEqual(res.body.daysOff, { night: 0, weekendNight: 1, weekend: 0, other: 1 });
    assert.equal((await call('GET', `/groups/${groupId}/placeholders/${ph}/summary?year=2031`, { cookie: xavi })).status, 404);
  });

  test('al retirar a un ficticio se borran sus días futuros; «borrar del todo» lo quita con todo', async () => {
    const ph = (await call('POST', `/groups/${groupId}/roster/placeholders`, { cookie: wanda, body: { name: 'Para retirar' } })).body.id as string;
    const put = (day: string) =>
      call('PUT', `/groups/${groupId}/roster/placeholders/${ph}/${day}`, { cookie: wanda, body: { shiftTypeIds: [types['Vacaciones']] } });
    await put('2020-03-02'); await put('2031-03-03');
    const days = async () => (await sql(ownerUrl, `SELECT to_char(day, 'YYYY-MM-DD') FROM roster_assignments WHERE placeholder_id = '${ph}' ORDER BY day`)).map((r) => r[0]);
    assert.equal((await call('PATCH', `/groups/${groupId}/roster/placeholders/${ph}`, { cookie: wanda, body: { archived: true } })).status, 200);
    assert.deepEqual(await days(), ['2020-03-02']);
    assert.equal((await call('DELETE', `/groups/${groupId}/roster/placeholders/${ph}`, { cookie: xavi })).status, 403);
    assert.equal((await call('DELETE', `/groups/${groupId}/roster/placeholders/${ph}`, { cookie: wanda })).status, 204);
    assert.deepEqual(await days(), []);
    assert.equal((await sql(ownerUrl, `SELECT count(*) FROM roster_placeholders WHERE id = '${ph}'`))[0]![0], '0');
    assert.equal((await call('DELETE', `/groups/${groupId}/roster/placeholders/${ph}`, { cookie: wanda })).status, 404);
  });
});

describe('Qué se puede pedir al empezar', () => {
  test('en un grupo nuevo se pueden pedir Vacaciones y Asuntos propios; Libre, Saliente y Baja no', async () => {
    const groupId = (await call('POST', `/organizations/${orgA}/groups`, { cookie: ana, body: { name: 'Grupo recién creado', iWork: false } })).body.id;
    const list = (await call('GET', `/groups/${groupId}/shift-types`, { cookie: ana })).body as { name: string; kind: string; requestable: boolean }[];
    assert.deepEqual(list.filter((t) => t.kind === 'absence' && t.requestable).map((t) => t.name).sort(), ['Asuntos propios', 'Vacaciones']);
    const make = async (body: object) =>
      (await call('POST', `/groups/${groupId}/shift-types`, { cookie: ana, body: { kind: 'absence', color: '#123456', ...body } })).body.requestable as boolean;
    assert.equal(await make({ name: 'Permiso nuevo' }), true);
    assert.equal(await make({ name: 'Otra baja', isHealth: true }), false);
    assert.equal(await make({ name: 'Sin pedir', requestable: false }), false);
  });

  test('el administrador acepta o rechaza todas las solicitudes, también las suyas', async () => {
    const groupId = (await call('POST', `/organizations/${orgA}/groups`, { cookie: ana, body: { name: 'Grupo de Ana que trabaja' } })).body.id;
    const vacation = ((await call('GET', `/groups/${groupId}/shift-types`, { cookie: ana })).body as { id: string; name: string }[])
      .find((t) => t.name === 'Vacaciones')!.id;
    const id = (await call('POST', `/groups/${groupId}/requests`, { cookie: ana, body: { shiftTypeId: vacation, from: '2031-07-01', to: '2031-07-02' } })).body.id as string;
    assert.ok((await call('GET', `/groups/${groupId}/requests`, { cookie: ana })).body.pending.some((r: { id: string }) => r.id === id));
    const res = await call('POST', `/groups/${groupId}/requests/${id}/approve`, { cookie: ana, body: {} });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.status, 'approved');
  });
});

describe('Turnos en el calendario del móvil (U6)', () => {
  test('la hora de Madrid pasa a UTC, con el horario de verano', () => {
    assert.equal(madridToUtc('2027-01-15', '07:00'), '20270115T060000Z');
    assert.equal(madridToUtc('2027-07-15', '07:00'), '20270715T050000Z');
    assert.equal(madridToUtc('2027-01-15', '07:00', 1), '20270116T060000Z');
  });

  test('cada uno, sus turnos y ausencias; el enlace se puede cambiar', async () => {
    const groupId = (await call('POST', `/organizations/${orgA}/groups`, { cookie: ana, body: { name: 'Grupo calendario' } })).body.id as string;
    const types: Record<string, string> = {};
    for (const t of (await call('GET', `/groups/${groupId}/shift-types`, { cookie: ana })).body as { id: string; name: string }[]) types[t.name] = t.id;
    const anaId = (await sql(ownerUrl, `SELECT id FROM users WHERE email = 'ana@example.com'`))[0]![0]!;
    assert.equal((await call('PATCH', `/groups/${groupId}/shift-types/${types['Noche']}`, { cookie: ana, body: { startsAt: '22:00', endsAt: '07:00' } })).status, 200);
    const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const [night, holiday, free] = [inDays(10), inDays(11), inDays(12)];
    for (const [day, name] of [[night, 'Noche'], [holiday, 'Vacaciones'], [free, 'Libre']] as const) {
      const res = await call('PUT', `/groups/${groupId}/roster/${anaId}/${day}`, { cookie: ana, body: { shiftTypeIds: [types[name]] } });
      assert.equal(res.status, 200, JSON.stringify(res.body));
    }
    const token = (await call('GET', '/me/calendar-feed', { cookie: ana })).body.token as string;
    assert.match(token, /^[a-f0-9]{64}$/);
    assert.equal((await call('GET', '/me/calendar-feed', { cookie: ana })).body.token, token);
    assert.equal((await call('GET', '/me/calendar-feed')).status, 401);

    // Sin sesión: lo abre el calendario del móvil.
    const res = await fetch(`${base}/calendar/${token}.ics`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/calendar/);
    const ics = (await res.text()).replace(/\r\n /g, '');
    assert.ok(ics.startsWith('BEGIN:VCALENDAR'));
    // La noche acaba al día siguiente; las vacaciones, todo el día; «Libre» no sale.
    assert.ok(ics.includes(`DTSTART:${madridToUtc(night, '22:00')}`), ics);
    assert.ok(ics.includes(`DTEND:${madridToUtc(night, '07:00', 1)}`), ics);
    assert.ok(ics.includes('SUMMARY:Noche · Grupo calendario'), ics);
    assert.ok(ics.includes(`DTSTART;VALUE=DATE:${holiday.replace(/-/g, '')}`), ics);
    assert.ok(!ics.includes(`${groupId}-${free}`), ics);

    // Un enlace nuevo: el anterior deja de valer.
    const fresh = (await call('POST', '/me/calendar-feed/reset', { cookie: ana })).body.token as string;
    assert.notEqual(fresh, token);
    assert.equal((await fetch(`${base}/calendar/${token}.ics`)).status, 404);
    assert.equal((await fetch(`${base}/calendar/${fresh}.ics`)).status, 200);
    assert.equal((await fetch(`${base}/calendar/nada.ics`)).status, 404);
  });
});

describe('Aviso de quien pide entrar en un grupo (N1c)', () => {
  test('llega a quien administra y se da por leído al aceptarla', async () => {
    const groupId = (await call('POST', `/organizations/${orgA}/groups`, { cookie: ana, body: { name: 'Grupo con puerta' } })).body.id as string;
    const token = (await call('GET', `/groups/${groupId}/invitation`, { cookie: ana })).body.token as string;
    const nuevo = await signUp('pide-entrar@example.com', 'Nuria Nueva');
    const requestId = (await call('POST', `/invitations/${token}/join`, { cookie: nuevo })).body.requestId as string;

    type N = { id: string; groupId: string; kind: string; body: string; link: string; read: boolean };
    const mine = async (cookie: string) =>
      ((await call('GET', '/notifications', { cookie })).body.items as N[]).filter((n) => n.groupId === groupId);
    const [notice] = await mine(ana);
    assert.ok(notice, 'a quien administra le llega el aviso');
    assert.equal(notice.kind, 'join');
    assert.equal(notice.link, 'requests');
    assert.equal(notice.read, false);
    assert.match(notice.body, /Nuria Nueva ha pedido entrar en el grupo/);
    assert.equal((await mine(nuevo)).length, 0, 'quien la pide no recibe aviso');

    assert.equal((await call('POST', `/groups/${groupId}/join-requests/${requestId}/approve`, { cookie: ana })).status, 200);
    assert.equal((await mine(ana)).find((n) => n.id === notice.id)?.read, true, 'aceptada, ya no hay nada que hacer');
  });
});
