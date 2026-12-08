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
