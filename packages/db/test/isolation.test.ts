// Pruebas contra un PostgreSQL real. Comprueban que:
//  - ninguna organización ve ni modifica datos de otra;
//  - los roles limitan quién cambia qué;
//  - la auditoría registra cada cambio y no se puede alterar;
//  - el sistema de migraciones es seguro de repetir.
//
// Variable: TEST_DATABASE_ADMIN_URL (superusuario, base `postgres`).
// Por defecto, el PostgreSQL de pruebas de docker-compose.yml (puerto 5433).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { APP_ROLE, AUTH_ROLE, OWNER_ROLE, bootstrap, dropDatabase } from '../src/bootstrap.ts';
import { migrate } from '../src/migrate.ts';
import { literal, sql, withCredentials } from '../src/client.ts';

const ADMIN_URL = process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://postgres:postgres@localhost:5433/postgres';
const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations', import.meta.url));
const DB = `turnos_test_${process.pid}`;
const OWNER_PASSWORD = 'owner-test-password';
const APP_PASSWORD = 'app-test-password';
const AUTH_PASSWORD = 'auth-test-password';

const ownerUrl = withCredentials(ADMIN_URL, OWNER_ROLE, OWNER_PASSWORD, DB);
const appUrl = withCredentials(ADMIN_URL, APP_ROLE, APP_PASSWORD, DB);
const authUrl = withCredentials(ADMIN_URL, AUTH_ROLE, AUTH_PASSWORD, DB);

/** Una fila por elemento, columnas separadas por tabulador (fácil de comparar). */
async function lines(url: string, script: string): Promise<string[]> {
  const rows = await sql(url, script);
  return rows.map((row) => row.map((v) => v ?? '').join('\t'));
}

/** Ejecuta SQL como la API, en nombre de un usuario (o de nadie). */
function as(userId: string | null, script: string): Promise<string[]> {
  const context = userId ? `SET LOCAL app.user_id = ${literal(userId)};` : '';
  return lines(appUrl, `BEGIN;\n${context}\n${script};\nCOMMIT;`);
}

/** Ejecuta SQL como propietario (salta RLS; solo para preparar y verificar). */
function asOwner(script: string): Promise<string[]> {
  return lines(ownerUrl, script);
}

const ana = randomUUID();   // crea la organización A
const bruno = randomUUID(); // crea la organización B
const carla = randomUUID(); // trabajadora del grupo 1 de A
const dani = randomUUID();  // administrador del grupo 1 de A
let orgA = '';
let orgB = '';
let group1 = '';
let group2 = '';

async function createUser(id: string, email: string, name: string): Promise<void> {
  await as(id, `INSERT INTO users (id, email, display_name) VALUES (${literal(id)}, ${literal(email)}, ${literal(name)})`);
}

before(async () => {
  await bootstrap({ adminUrl: ADMIN_URL, database: DB, ownerPassword: OWNER_PASSWORD, appPassword: APP_PASSWORD, authPassword: AUTH_PASSWORD });
  await migrate(ownerUrl, MIGRATIONS_DIR);

  await createUser(ana, 'ana@example.com', 'Ana');
  await createUser(bruno, 'bruno@example.com', 'Bruno');
  await createUser(carla, 'carla@example.com', 'Carla');
  await createUser(dani, 'dani@example.com', 'Dani');

  orgA = (await as(ana, `SELECT app.create_organization('Organización A')`))[0] ?? '';
  orgB = (await as(bruno, `SELECT app.create_organization('Organización B')`))[0] ?? '';

  await as(ana, `INSERT INTO organization_memberships (organization_id, user_id, role) VALUES
                   (${literal(orgA)}, ${literal(carla)}, 'member'),
                   (${literal(orgA)}, ${literal(dani)}, 'member')`);
  group1 = (await as(ana, `INSERT INTO groups (organization_id, name) VALUES (${literal(orgA)}, 'Grupo 1') RETURNING id`))[0] ?? '';
  group2 = (await as(ana, `INSERT INTO groups (organization_id, name) VALUES (${literal(orgA)}, 'Grupo 2') RETURNING id`))[0] ?? '';
  await as(ana, `INSERT INTO group_memberships (group_id, organization_id, user_id, role, access_mode) VALUES
                   (${literal(group1)}, ${literal(orgA)}, ${literal(dani)}, 'admin', 'requests'),
                   (${literal(group1)}, ${literal(orgA)}, ${literal(carla)}, 'worker', 'read_only')`);
});

after(async () => {
  await dropDatabase(ADMIN_URL, DB);
});

describe('Aislamiento entre organizaciones', () => {
  test('sin usuario identificado no se ve ninguna fila', async () => {
    for (const table of ['users', 'organizations', 'organization_memberships', 'groups', 'group_memberships', 'audit_events']) {
      assert.deepEqual(await as(null, `SELECT count(*) FROM ${table}`), ['0'], table);
    }
  });

  test('cada persona solo ve las organizaciones de las que es miembro', async () => {
    assert.deepEqual(await as(ana, 'SELECT id FROM organizations'), [orgA]);
    assert.deepEqual(await as(bruno, 'SELECT id FROM organizations'), [orgB]);
    assert.deepEqual(await as(bruno, 'SELECT count(*) FROM groups'), ['0']);
    assert.deepEqual(await as(bruno, 'SELECT count(*) FROM group_memberships'), ['0']);
  });

  test('cada persona solo ve a quien comparte organización con ella', async () => {
    assert.deepEqual(await as(bruno, 'SELECT email FROM users ORDER BY email'), ['bruno@example.com']);
    assert.deepEqual(await as(ana, 'SELECT email FROM users ORDER BY email'),
      ['ana@example.com', 'carla@example.com', 'dani@example.com']);
  });

  test('una consulta sin filtro por organización no devuelve datos ajenos', async () => {
    // Simula un fallo de la API que olvida el WHERE.
    const names = await as(bruno, 'SELECT name FROM organizations UNION ALL SELECT name FROM groups');
    assert.deepEqual(names, ['Organización B']);
  });

  test('no se puede crear un grupo en otra organización', async () => {
    await assert.rejects(as(bruno, `INSERT INTO groups (organization_id, name) VALUES (${literal(orgA)}, 'Intruso')`),
      /row-level security/);
  });

  test('no se puede modificar ni borrar otra organización', async () => {
    assert.deepEqual(await as(bruno, `UPDATE organizations SET name = 'Hackeada' WHERE id = ${literal(orgA)} RETURNING id`), []);
    assert.deepEqual(await as(bruno, `DELETE FROM groups WHERE organization_id = ${literal(orgA)} RETURNING id`), []);
    assert.deepEqual(await asOwner(`SELECT name FROM organizations WHERE id = ${literal(orgA)}`), ['Organización A']);
    assert.deepEqual(await asOwner(`SELECT count(*) FROM groups WHERE organization_id = ${literal(orgA)}`), ['2']);
  });

  test('nadie entra en otra organización por su cuenta', async () => {
    await assert.rejects(as(bruno, `INSERT INTO organization_memberships (organization_id, user_id, role)
                                    VALUES (${literal(orgA)}, ${literal(bruno)}, 'org_admin')`),
      /row-level security/);
  });

  test('una pertenencia a grupo debe ser de la misma organización que el grupo', async () => {
    await assert.rejects(asOwner(`INSERT INTO group_memberships (group_id, organization_id, user_id, role)
                                  VALUES (${literal(group1)}, ${literal(orgB)}, ${literal(bruno)}, 'worker')`),
      /foreign key/);
  });

  test('un grupo nunca cambia de organización', async () => {
    await assert.rejects(asOwner(`UPDATE groups SET organization_id = ${literal(orgB)} WHERE id = ${literal(group1)}`),
      /No se puede cambiar la organización/);
  });

  test('crear una organización exige un usuario identificado', async () => {
    await assert.rejects(as(null, `SELECT app.create_organization('Sin dueño')`), /usuario autenticado/);
  });
});

describe('Roles dentro de la organización', () => {
  test('quien crea la organización queda como administrador', async () => {
    assert.deepEqual(await as(ana, `SELECT role FROM organization_memberships WHERE user_id = ${literal(ana)}`), ['org_admin']);
  });

  test('un trabajador no puede crear grupos ni cambiar su modalidad de acceso', async () => {
    await assert.rejects(as(carla, `INSERT INTO groups (organization_id, name) VALUES (${literal(orgA)}, 'Mío')`),
      /row-level security/);
    assert.deepEqual(await as(carla, `UPDATE group_memberships SET access_mode = 'requests'
                                      WHERE user_id = ${literal(carla)} RETURNING user_id`), []);
  });

  test('el administrador de grupo gestiona su grupo y no otros', async () => {
    assert.deepEqual(await as(dani, `UPDATE group_memberships SET access_mode = 'requests'
                                     WHERE group_id = ${literal(group1)} AND user_id = ${literal(carla)} RETURNING access_mode`),
      ['requests']);
    await assert.rejects(as(dani, `INSERT INTO group_memberships (group_id, organization_id, user_id, role)
                                   VALUES (${literal(group2)}, ${literal(orgA)}, ${literal(carla)}, 'worker')`),
      /row-level security/);
  });

  test('un trabajador puede pertenecer a varios grupos (decisión A1)', async () => {
    await as(ana, `INSERT INTO group_memberships (group_id, organization_id, user_id, role)
                   VALUES (${literal(group2)}, ${literal(orgA)}, ${literal(carla)}, 'worker')`);
    assert.deepEqual(await as(carla, `SELECT count(*) FROM group_memberships WHERE user_id = ${literal(carla)}`), ['2']);
  });

  test('un grupo puede tener varios administradores (decisión A2)', async () => {
    await as(ana, `UPDATE group_memberships SET role = 'admin'
                   WHERE group_id = ${literal(group2)} AND user_id = ${literal(carla)}`);
    await as(ana, `INSERT INTO group_memberships (group_id, organization_id, user_id, role)
                   VALUES (${literal(group2)}, ${literal(orgA)}, ${literal(dani)}, 'admin')`);
    assert.deepEqual(await as(ana, `SELECT count(*) FROM group_memberships WHERE group_id = ${literal(group2)} AND role = 'admin'`), ['2']);
  });
});

describe('Auditoría', () => {
  test('registra quién hizo cada cambio', async () => {
    const rows = await asOwner(`SELECT action, actor_user_id FROM audit_events
                                WHERE entity_type = 'organizations' AND entity_id = ${literal(orgA)}`);
    assert.deepEqual(rows, [`insert\t${ana}`]);

    const change = await asOwner(`SELECT before ->> 'access_mode', after ->> 'access_mode', actor_user_id FROM audit_events
                                  WHERE entity_type = 'group_memberships' AND action = 'update'
                                    AND entity_id = ${literal(`${group1}:${carla}`)}`);
    assert.deepEqual(change, [`read_only\trequests\t${dani}`]);
  });

  test('solo el administrador de la organización la consulta', async () => {
    assert.ok(Number((await as(ana, 'SELECT count(*) FROM audit_events'))[0]) > 0);
    assert.deepEqual(await as(carla, 'SELECT count(*) FROM audit_events'), ['0']);
    assert.deepEqual(await as(bruno, `SELECT count(*) FROM audit_events WHERE organization_id = ${literal(orgA)}`), ['0']);
  });

  test('no se puede modificar ni borrar, ni siquiera el propietario', async () => {
    await assert.rejects(as(ana, 'DELETE FROM audit_events'), /permission denied/);
    await assert.rejects(asOwner('DELETE FROM audit_events'), /solo inserción/);
    await assert.rejects(asOwner(`UPDATE audit_events SET action = 'delete'`), /solo inserción/);
    await assert.rejects(asOwner('TRUNCATE audit_events'), /solo inserción/);
  });
});

describe('Rol de autenticación (turnos_auth)', () => {
  test('la API no puede leer sesiones ni contraseñas', async () => {
    for (const table of ['auth_sessions', 'auth_accounts', 'auth_verifications']) {
      await assert.rejects(as(ana, `SELECT count(*) FROM ${table}`), /permission denied/, table);
    }
  });

  test('da de alta usuarios sin app.user_id, y la API solo los ve con contexto', async () => {
    const eva = randomUUID();
    await lines(authUrl, `INSERT INTO users (id, email, display_name) VALUES (${literal(eva)}, 'eva@example.com', 'Eva')`);
    await lines(authUrl, `INSERT INTO auth_accounts (id, user_id, account_id, provider_id, password)
                         VALUES (${literal(randomUUID())}, ${literal(eva)}, ${literal(eva)}, 'credential', 'hash')`);
    assert.deepEqual(await as(null, `SELECT count(*) FROM users WHERE id = ${literal(eva)}`), ['0']);
    assert.deepEqual(await as(eva, 'SELECT email FROM users'), ['eva@example.com']);
  });

  test('no puede tocar organizaciones, grupos ni auditoría', async () => {
    for (const table of ['organizations', 'organization_memberships', 'groups', 'group_memberships', 'audit_events']) {
      await assert.rejects(lines(authUrl, `SELECT count(*) FROM ${table}`), /permission denied/, table);
    }
  });
});

describe('Invitaciones a grupos (0005)', () => {
  // En este punto: dani administra el grupo 1 de A; carla es trabajadora del grupo 1.
  const fran = randomUUID(); // no pertenece a ninguna organización
  const gina = randomUUID(); // tampoco
  const token = () => randomUUID().replaceAll('-', '');
  let firstToken = '';
  let franRequest = '';

  const invite = (userId: string, t: string) => as(userId, `INSERT INTO group_invitations (organization_id, group_id, token, created_by)
    VALUES (${literal(orgA)}, ${literal(group1)}, ${literal(t)}, ${literal(userId)}) RETURNING token`);

  before(async () => {
    await createUser(fran, 'fran@example.com', 'Fran');
    await createUser(gina, 'gina@example.com', 'Gina');
  });

  test('un trabajador sin permiso de invitar no ve ni crea el enlace', async () => {
    await assert.rejects(invite(carla, token()), /row-level security/);
    assert.deepEqual(await as(carla, 'SELECT count(*) FROM group_invitations'), ['0']);
  });

  test('el administrador del grupo crea el enlace, y solo hay uno activo por grupo (I5)', async () => {
    firstToken = token();
    assert.deepEqual(await invite(dani, firstToken), [firstToken]);
    await assert.rejects(invite(dani, token()), /group_invitations_one_active_idx/);
  });

  test('quien recibe el permiso de invitar ve el enlace, pero no lo desactiva (I1, I6)', async () => {
    await as(dani, `UPDATE group_memberships SET can_invite = true WHERE group_id = ${literal(group1)} AND user_id = ${literal(carla)}`);
    assert.deepEqual(await as(carla, 'SELECT token FROM group_invitations WHERE revoked_at IS NULL'), [firstToken]);
    assert.deepEqual(await as(carla, `UPDATE group_invitations SET revoked_at = now() WHERE token = ${literal(firstToken)} RETURNING id`), []);
  });

  test('un trabajador no puede darse el permiso de invitar', async () => {
    await as(dani, `UPDATE group_memberships SET can_invite = false WHERE group_id = ${literal(group1)} AND user_id = ${literal(carla)}`);
    assert.deepEqual(await as(carla, `UPDATE group_memberships SET can_invite = true
                                      WHERE group_id = ${literal(group1)} AND user_id = ${literal(carla)} RETURNING user_id`), []);
  });

  test('quien abre el enlace ve a qué grupo entraría, y pedirlo no le da acceso (I4)', async () => {
    assert.deepEqual(await as(fran, `SELECT group_name, organization_name, already_member, request_pending
                                     FROM app.invitation_preview(${literal(firstToken)})`), ['Grupo 1\tOrganización A\tf\tf']);
    franRequest = (await as(fran, `SELECT app.request_to_join(${literal(firstToken)})`))[0] ?? '';
    assert.deepEqual(await as(fran, `SELECT app.request_to_join(${literal(firstToken)})`), [franRequest], 'pedirlo dos veces no duplica');
    assert.deepEqual(await as(fran, 'SELECT count(*) FROM groups'), ['0']);
    assert.deepEqual(await as(fran, 'SELECT status FROM group_join_requests'), ['pending']);
  });

  test('solo los administradores ven y resuelven las solicitudes (I7)', async () => {
    await as(dani, `UPDATE group_memberships SET can_invite = true WHERE group_id = ${literal(group1)} AND user_id = ${literal(carla)}`);
    assert.deepEqual(await as(carla, 'SELECT count(*) FROM group_join_requests'), ['0']);
    await assert.rejects(as(carla, `SELECT app.resolve_join_request(${literal(franRequest)}, true)`), /Solicitud no encontrada/);
    await assert.rejects(as(bruno, `SELECT app.resolve_join_request(${literal(franRequest)}, true)`), /Solicitud no encontrada/);
    assert.deepEqual(await as(bruno, 'SELECT count(*) FROM group_invitations'), ['0']);
    assert.deepEqual(await as(dani, 'SELECT count(*) FROM group_join_requests'), ['1']);
    assert.deepEqual(await as(dani, `SELECT display_name, email FROM app.pending_join_requests(${literal(group1)})`),
      ['Fran\tfran@example.com']);
    await assert.rejects(as(carla, `SELECT * FROM app.pending_join_requests(${literal(group1)})`), /Grupo no encontrado/);
  });

  test('al aprobar, entra como trabajador con modalidad «con solicitudes» (I2)', async () => {
    await as(dani, `SELECT app.resolve_join_request(${literal(franRequest)}, true)`);
    assert.deepEqual(await as(fran, `SELECT role, access_mode, can_invite FROM group_memberships WHERE user_id = ${literal(fran)}`),
      ['worker\trequests\tf']);
    assert.deepEqual(await as(fran, `SELECT role FROM organization_memberships WHERE user_id = ${literal(fran)}`), ['member']);
    assert.deepEqual(await as(fran, 'SELECT name FROM groups ORDER BY name'), ['Grupo 1', 'Grupo 2']);
    await assert.rejects(as(dani, `SELECT app.resolve_join_request(${literal(franRequest)}, false)`), /ya está resuelta/);
    await assert.rejects(as(fran, `SELECT app.request_to_join(${literal(firstToken)})`), /Ya perteneces/);
  });

  test('al rechazar, no entra', async () => {
    const request = (await as(gina, `SELECT app.request_to_join(${literal(firstToken)})`))[0] ?? '';
    await as(ana, `SELECT app.resolve_join_request(${literal(request)}, false)`); // el administrador de organización también resuelve
    assert.deepEqual(await as(gina, 'SELECT count(*) FROM organizations'), ['0']);
    assert.deepEqual(await as(gina, 'SELECT status FROM group_join_requests'), ['rejected']);
  });

  test('un enlace desactivado deja de funcionar y se puede crear otro (I6)', async () => {
    await as(dani, `UPDATE group_invitations SET revoked_at = now(), revoked_by = ${literal(dani)} WHERE token = ${literal(firstToken)}`);
    await assert.rejects(as(gina, `SELECT * FROM app.invitation_preview(${literal(firstToken)})`), /ya no está activa/);
    await assert.rejects(as(gina, `SELECT app.request_to_join(${literal(firstToken)})`), /ya no está activa/);
    const second = token();
    assert.deepEqual(await invite(carla, second), [second], 'quien tiene el permiso crea el nuevo enlace');
  });

  test('las invitaciones y solicitudes quedan en la auditoría', async () => {
    const rows = await asOwner(`SELECT entity_type, action, count(*) FROM audit_events
                                WHERE entity_type IN ('group_invitations', 'group_join_requests')
                                GROUP BY 1, 2 ORDER BY 1, 2`);
    assert.deepEqual(rows, ['group_invitations\tinsert\t2', 'group_invitations\tupdate\t1',
                            'group_join_requests\tinsert\t2', 'group_join_requests\tupdate\t2']);
  });

  test('quien dejó el grupo pide volver con el enlace activo y solo vuelve si lo aprueban, sin permiso de invitar (I10)', async () => {
    const membership = `SELECT left_at IS NULL, can_invite FROM group_memberships
                         WHERE group_id = ${literal(group1)} AND user_id = ${literal(fran)}`;
    await as(dani, `UPDATE group_memberships SET can_invite = true WHERE group_id = ${literal(group1)} AND user_id = ${literal(fran)}`);
    await as(dani, `UPDATE group_memberships SET left_at = now() WHERE group_id = ${literal(group1)} AND user_id = ${literal(fran)}`);
    const [active = ''] = await asOwner(`SELECT token FROM group_invitations WHERE group_id = ${literal(group1)} AND revoked_at IS NULL`);

    const request = (await as(fran, `SELECT app.request_to_join(${literal(active)})`))[0] ?? '';
    assert.deepEqual(await as(dani, membership), ['f\tt'], 'pedirlo no le devuelve al grupo');

    await as(dani, `SELECT app.resolve_join_request(${literal(request)}, true)`);
    assert.deepEqual(await as(dani, membership), ['t\tf'], 'vuelve como trabajador, sin el permiso de invitar');
  });
});

describe('Lista de miembros del grupo (0006)', () => {
  // En este punto: dani administra el grupo 1 de A; carla es trabajadora del grupo 1.
  const visibility = (userId: string) =>
    as(userId, `SELECT members_visible_to_workers FROM groups WHERE id = ${literal(group1)}`);

  test('por defecto los trabajadores ven la lista (I9)', async () => {
    assert.deepEqual(await visibility(carla), ['t']);
  });

  test('un trabajador no puede ocultarla', async () => {
    assert.deepEqual(await as(carla, `UPDATE groups SET members_visible_to_workers = false
                                      WHERE id = ${literal(group1)} RETURNING id`), []);
    assert.deepEqual(await visibility(carla), ['t']);
  });

  test('el administrador del grupo la oculta, y queda en la auditoría', async () => {
    assert.deepEqual(await as(dani, `UPDATE groups SET members_visible_to_workers = false
                                     WHERE id = ${literal(group1)} RETURNING members_visible_to_workers`), ['f']);
    const audited = await asOwner(`SELECT count(*) FROM audit_events
                                   WHERE entity_type = 'groups' AND action = 'update' AND entity_id = ${literal(group1)}`);
    assert.deepEqual(audited, ['1']);
    await as(dani, `UPDATE groups SET members_visible_to_workers = true WHERE id = ${literal(group1)}`);
  });
});

describe('Tipos de turno y ausencia (0007)', () => {
  // En este punto: dani administra el grupo 1 de A; carla es trabajadora del grupo 1; bruno es de otra organización.
  const types = (userId: string, group: string) =>
    as(userId, `SELECT kind, name, coalesce(system_key, '-'), is_health FROM shift_types
                WHERE group_id = ${literal(group)} AND archived_at IS NULL ORDER BY kind DESC, sort_order`);
  const insertShift = (userId: string, name: string, extra = '') =>
    as(userId, `INSERT INTO shift_types (organization_id, group_id, kind, name, color${extra ? ', starts_at, ends_at' : ''})
                VALUES (${literal(orgA)}, ${literal(group1)}, 'shift', ${literal(name)}, '#123456'${extra}) RETURNING id`);
  const fixedId = async (key: string) =>
    (await asOwner(`SELECT id FROM shift_types WHERE group_id = ${literal(group1)} AND system_key = ${literal(key)}`))[0] ?? '';

  test('cada grupo nace con Mañana, Tarde y Noche y la lista fija de ausencias (T1, T2)', async () => {
    const expected = [
      'shift\tMañana\t-\tf', 'shift\tTarde\t-\tf', 'shift\tNoche\t-\tf',
      'absence\tLibre\tfree\tf', 'absence\tSaliente\tpost_night\tf', 'absence\tVacaciones\tvacation\tf',
      'absence\tAsuntos propios\tpersonal\tf', 'absence\tBaja médica\tsick_leave\tt',
    ];
    assert.deepEqual(await types(carla, group1), expected, 'los ve un trabajador del grupo');
    assert.deepEqual(await types(ana, group2), expected, 'cada grupo nuevo recibe los suyos');
  });

  test('no se ven los tipos de otra organización', async () => {
    assert.deepEqual(await as(bruno, `SELECT count(*) FROM shift_types WHERE group_id = ${literal(group1)}`), ['0']);
  });

  test('los crean y cambian los administradores, no los trabajadores', async () => {
    await assert.rejects(insertShift(carla, 'Partido'), /row-level security/);
    assert.equal((await insertShift(dani, 'Partido')).length, 1, 'el administrador del grupo');
    assert.equal((await insertShift(ana, 'Refuerzo')).length, 1, 'el administrador de la organización');
    assert.deepEqual(await as(carla, `UPDATE shift_types SET color = '#000000' WHERE group_id = ${literal(group1)} RETURNING id`), []);
  });

  test('las horas son opcionales, van juntas y una noche puede terminar al día siguiente (B1)', async () => {
    assert.equal((await insertShift(dani, 'Noche larga', `, '22:00', '07:00'`)).length, 1);
    await assert.rejects(as(dani, `INSERT INTO shift_types (organization_id, group_id, kind, name, color, starts_at)
                                   VALUES (${literal(orgA)}, ${literal(group1)}, 'shift', 'Sin fin', '#123456', '08:00')`), /check constraint/);
    await assert.rejects(as(dani, `INSERT INTO shift_types (organization_id, group_id, kind, name, color, starts_at, ends_at)
                                   VALUES (${literal(orgA)}, ${literal(group1)}, 'absence', 'Curso', '#123456', '08:00', '15:00')`), /check constraint/,
      'una ausencia no lleva horas');
  });

  test('dos tipos en uso no se llaman igual en el grupo', async () => {
    await assert.rejects(insertShift(dani, ' mañana '), /shift_types_name_idx/);
  });

  test('un turno se retira (no se borra) y su nombre queda libre', async () => {
    assert.deepEqual(await as(dani, `UPDATE shift_types SET archived_at = now()
                                     WHERE group_id = ${literal(group1)} AND name = 'Tarde' RETURNING name`), ['Tarde']);
    await assert.rejects(as(dani, `DELETE FROM shift_types WHERE group_id = ${literal(group1)}`), /permission denied/);
    assert.equal((await insertShift(dani, 'Tarde')).length, 1);
  });

  test('la lista fija de ausencias se modifica pero no se retira, y la baja médica es siempre de salud (T2, F1)', async () => {
    const vacation = await fixedId('vacation');
    assert.deepEqual(await as(dani, `UPDATE shift_types SET name = 'Vacaciones anuales', color = '#2e7d32'
                                     WHERE id = ${literal(vacation)} RETURNING name`), ['Vacaciones anuales']);
    await assert.rejects(as(dani, `UPDATE shift_types SET archived_at = now() WHERE id = ${literal(vacation)}`), /no se pueden retirar/);
    await assert.rejects(as(dani, `UPDATE shift_types SET is_health = false WHERE id = ${literal(await fixedId('sick_leave'))}`),
      /siempre una ausencia de salud/);
    await assert.rejects(as(dani, `UPDATE shift_types SET system_key = NULL WHERE id = ${literal(vacation)}`), /permission denied/);
  });

  test('se pueden añadir ausencias propias y marcarlas de salud', async () => {
    const [id = ''] = await as(dani, `INSERT INTO shift_types (organization_id, group_id, kind, name, color, is_health)
                                      VALUES (${literal(orgA)}, ${literal(group1)}, 'absence', 'Consulta médica', '#c62828', true) RETURNING id`);
    assert.deepEqual(await as(carla, `SELECT is_health FROM shift_types WHERE id = ${literal(id)}`), ['t']);
    await assert.rejects(as(dani, `INSERT INTO shift_types (organization_id, group_id, kind, name, color, is_health)
                                   VALUES (${literal(orgA)}, ${literal(group1)}, 'shift', 'Turno raro', '#123456', true)`), /check constraint/,
      'un turno no es de salud');
  });

  test('los cambios quedan en la auditoría', async () => {
    const [count = '0'] = await asOwner(`SELECT count(*) FROM audit_events WHERE entity_type = 'shift_types' AND action = 'update'`);
    assert.ok(Number(count) >= 2);
  });
});

describe('Cuadrante (0008)', () => {
  // Eva y Fede: trabajadores nuevos del grupo 1 de A. Dani lo administra; Ana administra la organización.
  const eva = randomUUID();
  const fede = randomUUID();
  const typeId = async (name: string) =>
    (await asOwner(`SELECT id FROM shift_types WHERE group_id = ${literal(group1)} AND name = ${literal(name)} AND archived_at IS NULL`))[0] ?? '';
  const assign = (actor: string, user: string, day: string, type: string) =>
    as(actor, `INSERT INTO roster_assignments (organization_id, group_id, user_id, day, shift_type_id)
               VALUES (${literal(orgA)}, ${literal(group1)}, ${literal(user)}, ${literal(day)}, ${literal(type)}) RETURNING kind`);
  const roster = (actor: string) =>
    as(actor, `SELECT u.display_name, r.day, t.name FROM app.group_roster(${literal(group1)}, '2027-01-01', '2027-01-31') r
               JOIN users u ON u.id = r.user_id JOIN shift_types t ON t.id = r.shift_type_id ORDER BY 1, 2, 3`);
  const setting = (sql: string) => as(ana, `UPDATE groups SET ${sql} WHERE id = ${literal(group1)}`);

  before(async () => {
    await createUser(eva, 'eva.cuadrante@example.com', 'Eva');
    await createUser(fede, 'fede.cuadrante@example.com', 'Fede');
    await as(ana, `INSERT INTO organization_memberships (organization_id, user_id, role) VALUES
                     (${literal(orgA)}, ${literal(eva)}, 'member'), (${literal(orgA)}, ${literal(fede)}, 'member')`);
    await as(ana, `INSERT INTO group_memberships (group_id, organization_id, user_id, role, access_mode) VALUES
                     (${literal(group1)}, ${literal(orgA)}, ${literal(eva)}, 'worker', 'requests'),
                     (${literal(group1)}, ${literal(orgA)}, ${literal(fede)}, 'worker', 'requests')`);
  });

  test('el administrador asigna turnos y ausencias; un trabajador no', async () => {
    assert.deepEqual(await assign(dani, eva, '2027-01-04', await typeId('Mañana')), ['shift']);
    assert.deepEqual(await assign(ana, eva, '2027-01-05', await typeId('Baja médica')), ['absence']);
    assert.deepEqual(await assign(dani, eva, '2027-01-06', await typeId('Asuntos propios')), ['absence']);
    assert.deepEqual(await assign(dani, fede, '2027-01-04', await typeId('Noche')), ['shift']);
    await assert.rejects(assign(eva, fede, '2027-01-07', await typeId('Mañana')), /row-level security/);
  });

  test('por defecto, un día no puede tener a la vez turno y ausencia, ni dos turnos (C1, C4)', async () => {
    await assert.rejects(assign(dani, eva, '2027-01-04', await typeId('Libre')), /a la vez un turno y una ausencia/);
    await assert.rejects(assign(dani, eva, '2027-01-04', await typeId('Noche')), /roster_one_per_kind/);
  });

  test('si el administrador lo activa, un día puede tener un turno y una ausencia (C4)', async () => {
    await setting('shift_and_absence_same_day = true');
    assert.deepEqual(await assign(dani, fede, '2027-01-04', await typeId('Asuntos propios')), ['absence']);
    await setting('shift_and_absence_same_day = false');
  });

  test('solo tipos en uso del propio grupo y personas del grupo', async () => {
    const otherGroupType = (await asOwner(`SELECT id FROM shift_types WHERE group_id = ${literal(group2)} AND name = 'Mañana'`))[0] ?? '';
    await assert.rejects(assign(dani, eva, '2027-01-08', otherGroupType), /no es de este grupo/);
    await assert.rejects(assign(ana, ana, '2027-01-08', await typeId('Mañana')), /no pertenece al grupo/);
    const [retired = ''] = await as(dani, `INSERT INTO shift_types (organization_id, group_id, kind, name, color)
                                          VALUES (${literal(orgA)}, ${literal(group1)}, 'shift', 'Viejo', '#123456') RETURNING id`);
    await as(dani, `UPDATE shift_types SET archived_at = now() WHERE id = ${literal(retired)}`);
    await assert.rejects(assign(dani, eva, '2027-01-08', retired), /retirado/);
  });

  test('cada uno ve lo suyo con el motivo real; los compañeros ven sus ausencias como «Libre» (C5, F1)', async () => {
    assert.deepEqual(await roster(eva), [
      'Eva\t2027-01-04\tMañana', 'Eva\t2027-01-05\tBaja médica', 'Eva\t2027-01-06\tAsuntos propios',
      'Fede\t2027-01-04\tLibre', 'Fede\t2027-01-04\tNoche',
    ]);
    assert.deepEqual(await roster(fede), [
      'Eva\t2027-01-04\tMañana', 'Eva\t2027-01-05\tLibre', 'Eva\t2027-01-06\tLibre',
      'Fede\t2027-01-04\tAsuntos propios', 'Fede\t2027-01-04\tNoche',
    ]);
  });

  test('el administrador ve siempre los motivos', async () => {
    assert.ok((await roster(dani)).includes('Eva\t2027-01-05\tBaja médica'));
    assert.ok((await roster(ana)).includes('Eva\t2027-01-06\tAsuntos propios'));
  });

  test('si se permite ver el motivo, los compañeros lo ven, salvo las ausencias de salud (F1)', async () => {
    await setting('absence_reason_visible = true');
    const seen = await roster(fede);
    assert.ok(seen.includes('Eva\t2027-01-06\tAsuntos propios'));
    assert.ok(seen.includes('Eva\t2027-01-05\tLibre'));
    await setting('absence_reason_visible = false');
  });

  test('si el administrador oculta el cuadrante colectivo, cada uno ve solo lo suyo (C5)', async () => {
    await setting('collective_roster_visible = false');
    assert.ok((await roster(fede)).every((line) => line.startsWith('Fede')));
    assert.equal((await roster(dani)).length, 5, 'el administrador lo sigue viendo todo');
    await setting('collective_roster_visible = true');
  });

  test('la tabla directa solo muestra lo propio a un trabajador, y nada a otra organización', async () => {
    assert.deepEqual(await as(fede, `SELECT DISTINCT user_id FROM roster_assignments`), [fede]);
    assert.deepEqual(await as(bruno, `SELECT count(*) FROM roster_assignments`), ['0']);
    assert.deepEqual(await as(bruno, `SELECT count(*) FROM app.group_roster(${literal(group1)}, '2027-01-01', '2027-01-31')`), ['0']);
  });

  test('vaciar un día es borrar su asignación (C2), y queda en la auditoría', async () => {
    assert.equal((await as(dani, `DELETE FROM roster_assignments WHERE user_id = ${literal(eva)} AND day = '2027-01-06' RETURNING id`)).length, 1);
    assert.deepEqual(await as(eva, `DELETE FROM roster_assignments WHERE user_id = ${literal(eva)} RETURNING id`), [],
      'un trabajador no puede borrar ni lo suyo');
    const [n = '0'] = await asOwner(`SELECT count(*) FROM audit_events WHERE entity_type = 'roster_assignments' AND action = 'delete'`);
    assert.equal(n, '1');
  });

  test('un turno partido tiene dos tramos con horas (C1)', async () => {
    assert.equal((await as(dani, `INSERT INTO shift_types (organization_id, group_id, kind, name, color, starts_at, ends_at, starts_at2, ends_at2)
                                  VALUES (${literal(orgA)}, ${literal(group1)}, 'shift', 'Partido corto', '#123456', '08:00', '12:00', '15:00', '19:00')
                                  RETURNING id`)).length, 1);
    await assert.rejects(as(dani, `INSERT INTO shift_types (organization_id, group_id, kind, name, color, starts_at2, ends_at2)
                                   VALUES (${literal(orgA)}, ${literal(group1)}, 'shift', 'Raro', '#123456', '15:00', '19:00')`), /check constraint/);
  });
});

describe('Organizar el cuadrante sin empleados (0010)', () => {
  // Ana (administradora de la organización) prepara el grupo 2 de A. Gema entra después;
  // Hugo es de la organización pero no del grupo; Bruno es de otra organización.
  const gema = randomUUID();
  const hugo = randomUUID();
  const typeId = async (name: string) =>
    (await asOwner(`SELECT id FROM shift_types WHERE group_id = ${literal(group2)} AND name = ${literal(name)} AND archived_at IS NULL`))[0] ?? '';
  const plan = async (actor: string, day: string, type: string) =>
    as(actor, `INSERT INTO roster_assignments (organization_id, group_id, day, shift_type_id)
               VALUES (${literal(orgA)}, ${literal(group2)}, ${literal(day)}, ${literal(await typeId(type))}) RETURNING kind`);
  const forPlaceholder = async (placeholder: string, day: string, type: string) =>
    as(ana, `INSERT INTO roster_assignments (organization_id, group_id, placeholder_id, day, shift_type_id)
             VALUES (${literal(orgA)}, ${literal(group2)}, ${literal(placeholder)}, ${literal(day)}, ${literal(await typeId(type))}) RETURNING kind`);
  const roster = (actor: string) =>
    as(actor, `SELECT coalesce(u.display_name, p.name, 'GRUPO'), r.day, t.name, r.source
                 FROM app.group_roster(${literal(group2)}, '2027-05-01', '2027-05-31') r
                 LEFT JOIN users u ON u.id = r.user_id LEFT JOIN roster_placeholders p ON p.id = r.placeholder_id
                 JOIN shift_types t ON t.id = r.shift_type_id
                WHERE u.id IS NULL OR u.id = ANY (ARRAY[${literal(gema)}]::uuid[]) ORDER BY 1, 2, 3`);
  let placeholder = '';

  before(async () => {
    await createUser(gema, 'gema.cuadrante@example.com', 'Gema');
    await createUser(hugo, 'hugo.cuadrante@example.com', 'Hugo');
    await as(ana, `INSERT INTO organization_memberships (organization_id, user_id, role) VALUES
                     (${literal(orgA)}, ${literal(gema)}, 'member'), (${literal(orgA)}, ${literal(hugo)}, 'member')`);
  });

  test('sin miembros, el administrador pone el turno del grupo (O1)', async () => {
    assert.deepEqual(await plan(ana, '2027-05-03', 'Mañana'), ['shift']);
    assert.deepEqual(await plan(ana, '2027-05-04', 'Noche'), ['shift']);
    await assert.rejects(plan(ana, '2027-05-03', 'Tarde'), /roster_one_per_kind_group/);
    await assert.rejects(plan(hugo, '2027-05-05', 'Mañana'), /row-level security/);
  });

  test('y crea empleados ficticios con sus turnos, que solo él ve (O4, O5)', async () => {
    [placeholder = ''] = await as(ana, `INSERT INTO roster_placeholders (organization_id, group_id, name)
                                       VALUES (${literal(orgA)}, ${literal(group2)}, 'Empleado 1') RETURNING id`);
    assert.deepEqual(await forPlaceholder(placeholder, '2027-05-03', 'Tarde'), ['shift']);
    assert.deepEqual(await forPlaceholder(placeholder, '2027-05-20', 'Noche'), ['shift']);
    assert.deepEqual(await as(hugo, `SELECT count(*) FROM roster_placeholders`), ['0']);
    assert.deepEqual(await as(bruno, `SELECT count(*) FROM roster_placeholders`), ['0']);
    assert.deepEqual(await roster(ana), [
      'Empleado 1\t2027-05-03\tTarde\tplaceholder', 'Empleado 1\t2027-05-20\tNoche\tplaceholder',
      'GRUPO\t2027-05-03\tMañana\tplan', 'GRUPO\t2027-05-04\tNoche\tplan',
    ]);
  });

  test('en «mismo turno para todos», quien entra recibe el turno del grupo; lo suyo manda (O2, O3)', async () => {
    await as(ana, `UPDATE groups SET roster_mode = 'shared' WHERE id = ${literal(group2)}`);
    await as(ana, `INSERT INTO group_memberships (group_id, organization_id, user_id, role, access_mode)
                   VALUES (${literal(group2)}, ${literal(orgA)}, ${literal(gema)}, 'worker', 'requests')`);
    const gemaSees = await roster(gema);
    assert.deepEqual(gemaSees, ['Gema\t2027-05-03\tMañana\tgroup', 'Gema\t2027-05-04\tNoche\tgroup'], 'no ve ni el plan ni los ficticios');
    const anaSees = await roster(ana);
    assert.ok(anaSees.includes('Empleado 1\t2027-05-04\tNoche\tgroup'), 'el ficticio también recibe el turno del grupo');
    assert.ok(anaSees.includes('Empleado 1\t2027-05-03\tTarde\tplaceholder'), 'lo suyo manda sobre el turno del grupo');
    assert.ok(!anaSees.includes('Empleado 1\t2027-05-03\tMañana\tgroup'));

    await as(ana, `INSERT INTO roster_assignments (organization_id, group_id, user_id, day, shift_type_id)
                   VALUES (${literal(orgA)}, ${literal(group2)}, ${literal(gema)}, '2027-05-04', ${literal(await typeId('Vacaciones'))})`);
    assert.deepEqual(await roster(gema), ['Gema\t2027-05-03\tMañana\tgroup', 'Gema\t2027-05-04\tVacaciones\tpersonal']);
  });

  test('en «turnos distintos», el turno del grupo no se aplica a nadie', async () => {
    await as(ana, `UPDATE groups SET roster_mode = 'individual' WHERE id = ${literal(group2)}`);
    assert.deepEqual(await roster(gema), ['Gema\t2027-05-04\tVacaciones\tpersonal']);
  });

  test('un empleado real sustituye a un ficticio desde una fecha (O4)', async () => {
    await assert.rejects(as(hugo, `SELECT app.replace_placeholder(${literal(placeholder)}, ${literal(gema)}, '2027-05-10')`), /no encontrado/);
    assert.deepEqual(await as(ana, `SELECT app.replace_placeholder(${literal(placeholder)}, ${literal(gema)}, '2027-05-10')`), ['1']);
    const after = await roster(ana);
    assert.ok(after.includes('Gema\t2027-05-20\tNoche\tpersonal'), 'hereda lo de después de la fecha');
    assert.ok(after.includes('Empleado 1\t2027-05-03\tTarde\tplaceholder'), 'lo anterior queda en el ficticio');
    assert.deepEqual(await as(ana, `SELECT archived_at IS NOT NULL, replaced_by FROM roster_placeholders WHERE id = ${literal(placeholder)}`), [`t\t${gema}`]);
    await assert.rejects(forPlaceholder(placeholder, '2027-05-25', 'Mañana'), /ya está retirado/);
    await assert.rejects(as(ana, `SELECT app.replace_placeholder(${literal(placeholder)}, ${literal(gema)}, '2027-05-10')`), /ya está retirado/);
  });

  test('solo se sustituye por alguien del grupo', async () => {
    const [other = ''] = await as(ana, `INSERT INTO roster_placeholders (organization_id, group_id, name)
                                       VALUES (${literal(orgA)}, ${literal(group2)}, 'Empleado 2') RETURNING id`);
    await assert.rejects(as(ana, `SELECT app.replace_placeholder(${literal(other)}, ${literal(hugo)}, '2027-05-01')`), /no pertenece al grupo/);
  });
});

describe('Ciclos (0011)', () => {
  // Grupo 2 de A: Ana lo administra; Gema es miembro; Hugo es de la organización pero no del grupo.
  let gema = '';
  let hugo = '';
  let sixBySix = '';
  const typeId = async (name: string) =>
    (await asOwner(`SELECT id FROM shift_types WHERE group_id = ${literal(group2)} AND name = ${literal(name)} AND archived_at IS NULL`))[0] ?? '';
  const days = (who: 'gema' | 'plan', from: string, to: string) =>
    asOwner(`SELECT to_char(a.day, 'DD'), t.name, a.origin FROM roster_assignments a JOIN shift_types t ON t.id = a.shift_type_id
              WHERE a.group_id = ${literal(group2)} AND a.day BETWEEN ${literal(from)} AND ${literal(to)} AND a.placeholder_id IS NULL
                AND ${who === 'gema' ? `a.user_id = ${literal(gema)}` : 'a.user_id IS NULL'} ORDER BY a.day, t.kind DESC`);
  const apply = (actor: string, target: string, from: string, to: string, keep: boolean) =>
    as(actor, `SELECT app.apply_pattern(${literal(sixBySix)}, ${target}, NULL, ${literal(from)}, ${literal(to)}, ${keep})`);

  before(async () => {
    gema = (await asOwner(`SELECT id FROM users WHERE email = 'gema.cuadrante@example.com'`))[0] ?? '';
    hugo = (await asOwner(`SELECT id FROM users WHERE email = 'hugo.cuadrante@example.com'`))[0] ?? '';
  });

  test('el administrador guarda un ciclo con nombre (P4); los demás no', async () => {
    const [m, t, n, s, l] = await Promise.all(['Mañana', 'Tarde', 'Noche', 'Saliente', 'Libre'].map(typeId));
    const steps = `ARRAY[${[m, m, t, t, n, n, s, l, l, l, l, l].map((id) => literal(id ?? "")).join(', ')}]::uuid[]`;
    [sixBySix = ''] = await as(ana, `INSERT INTO roster_patterns (organization_id, group_id, name, steps)
                                    VALUES (${literal(orgA)}, ${literal(group2)}, '6x6', ${steps}) RETURNING id`);
    assert.ok(sixBySix);
    await assert.rejects(as(hugo, `INSERT INTO roster_patterns (organization_id, group_id, name, steps)
                                   VALUES (${literal(orgA)}, ${literal(group2)}, 'Mío', ${steps})`), /row-level security/);
    assert.deepEqual(await as(gema, 'SELECT count(*) FROM roster_patterns'), ['0']);
    const otherGroup = (await asOwner(`SELECT id FROM shift_types WHERE group_id = ${literal(group1)} AND name = 'Mañana'`))[0] ?? '';
    await assert.rejects(as(ana, `INSERT INTO roster_patterns (organization_id, group_id, name, steps)
                                  VALUES (${literal(orgA)}, ${literal(group2)}, 'Mal', ARRAY[${literal(otherGroup)}]::uuid[])`), /Algún paso/);
  });

  test('aplicado a una persona, repite la secuencia en bucle desde el día de inicio (P1, P3)', async () => {
    assert.deepEqual(await apply(ana, literal(gema), '2027-07-01', '2027-07-31', true), ['31']);
    const july = await days('gema', '2027-07-01', '2027-07-14');
    assert.deepEqual(july.map((r) => r.split('\t')[1]), [
      'Mañana', 'Mañana', 'Tarde', 'Tarde', 'Noche', 'Noche', 'Saliente', 'Libre', 'Libre', 'Libre', 'Libre', 'Libre',
      'Mañana', 'Mañana',
    ]);
    assert.ok(july.every((r) => r.endsWith('generated')));
  });

  test('y al «Turno del grupo»', async () => {
    assert.deepEqual(await apply(ana, 'NULL', '2027-07-04', '2027-07-05', true), ['2']);
    assert.deepEqual(await days('plan', '2027-07-04', '2027-07-05'), ['04\tMañana\tgenerated', '05\tMañana\tgenerated']);
  });

  test('cuenta los días cambiados a mano y deja elegir: respetarlos o sustituirlos (P2)', async () => {
    await asOwner(`DELETE FROM roster_assignments WHERE user_id = ${literal(gema)} AND day = '2027-07-03'`);
    await as(ana, `INSERT INTO roster_assignments (organization_id, group_id, user_id, day, shift_type_id)
                   VALUES (${literal(orgA)}, ${literal(group2)}, ${literal(gema)}, '2027-07-03', ${literal(await typeId('Vacaciones'))})`);
    assert.deepEqual(await as(ana, `SELECT app.pattern_conflicts(${literal(sixBySix)}, ${literal(gema)}, NULL, '2027-07-01', '2027-07-31')`), ['1']);

    assert.deepEqual(await apply(ana, literal(gema), '2027-07-01', '2027-07-31', true), ['30'], 'respeta el día cambiado');
    assert.deepEqual(await days('gema', '2027-07-03', '2027-07-03'), ['03\tVacaciones\tmanual']);

    assert.deepEqual(await apply(ana, literal(gema), '2027-07-01', '2027-07-31', false), ['31'], 'lo sustituye');
    assert.deepEqual(await days('gema', '2027-07-03', '2027-07-03'), ['03\tTarde\tgenerated']);
  });

  test('solo un administrador lo aplica, a alguien del grupo y en un periodo razonable', async () => {
    await assert.rejects(apply(gema, literal(gema), '2027-07-01', '2027-07-31', true), /Ciclo no encontrado/);
    await assert.rejects(apply(ana, literal(hugo), '2027-07-01', '2027-07-31', true), /no pertenece al grupo/);
    await assert.rejects(apply(ana, literal(gema), '2027-07-31', '2027-07-01', true), /como mucho unos tres años/);
    await assert.rejects(apply(ana, literal(gema), '2027-01-01', '2031-01-01', true), /como mucho unos tres años/);
  });
});

describe('Migraciones', () => {
  test('repetirlas no aplica nada dos veces', async () => {
    const result = await migrate(ownerUrl, MIGRATIONS_DIR);
    assert.deepEqual(result.applied, []);
    assert.equal(result.skipped.length, readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).length);
  });

  test('detecta una migración ya aplicada que se ha editado', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'turnos-migr-'));
    try {
      cpSync(MIGRATIONS_DIR, dir, { recursive: true });
      const file = join(dir, '0001_core.sql');
      writeFileSync(file, `${readFileSync(file, 'utf8')}\n-- editada`);
      await assert.rejects(migrate(ownerUrl, dir), /ha cambiado/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Festivos locales (0013)', () => {
  // Grupo 2 de A: Ana lo administra; Gema es miembro; Hugo es de la organización pero no del grupo.
  let gema = '';
  let hugo = '';
  const add = (actor: string, day: string) => as(actor, `INSERT INTO group_holidays (organization_id, group_id, day, name)
                                                        VALUES (${literal(orgA)}, ${literal(group2)}, ${literal(day)}, 'Fiesta del pueblo') RETURNING id`);

  before(async () => {
    gema = (await asOwner(`SELECT id FROM users WHERE email = 'gema.cuadrante@example.com'`))[0] ?? '';
    hugo = (await asOwner(`SELECT id FROM users WHERE email = 'hugo.cuadrante@example.com'`))[0] ?? '';
  });

  test('los añade el administrador y los ven los miembros del grupo, nadie más', async () => {
    const [id = ''] = await add(ana, '2027-09-20');
    assert.ok(id);
    await assert.rejects(add(gema, '2027-09-21'), /row-level security/);
    await assert.rejects(add(hugo, '2027-09-21'), /row-level security/);
    await assert.rejects(add(ana, '2027-09-20'), /group_holidays_group_id_day_key/);
    assert.deepEqual(await as(gema, 'SELECT name FROM group_holidays'), ['Fiesta del pueblo']);
    assert.deepEqual(await as(hugo, 'SELECT count(*) FROM group_holidays'), ['0']);
    assert.deepEqual(await as(gema, `DELETE FROM group_holidays WHERE id = ${literal(id)} RETURNING id`), []);
    assert.deepEqual(await as(ana, `DELETE FROM group_holidays WHERE id = ${literal(id)} RETURNING id`), [id]);
  });

  test('la comunidad del grupo solo admite los códigos de la app', async () => {
    await as(ana, `UPDATE groups SET holidays_visible = true, holiday_region = 'MD' WHERE id = ${literal(group2)}`);
    await assert.rejects(as(ana, `UPDATE groups SET holiday_region = 'XX' WHERE id = ${literal(group2)}`), /check constraint/);
  });
});
