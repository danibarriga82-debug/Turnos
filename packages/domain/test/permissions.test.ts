import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  GROUP_ADMIN_ACTIONS,
  ORGANIZATION_ACTIONS,
  SELF_ACTIONS,
  can,
  type Actor,
  type GroupSettings,
} from '../src/index.ts';

const visible: GroupSettings = { collectiveCalendarVisibleToWorkers: true, membersVisibleToWorkers: true };
const hidden: GroupSettings = { collectiveCalendarVisibleToWorkers: false, membersVisibleToWorkers: true };

const outsider: Actor = { organizationRole: null, membership: null };
const orgAdmin: Actor = { organizationRole: 'org_admin', membership: null };
const groupAdmin: Actor = { organizationRole: 'member', membership: { role: 'admin', accessMode: 'requests', active: true, canInvite: false } };
const readOnlyWorker: Actor = { organizationRole: 'member', membership: { role: 'worker', accessMode: 'read_only', active: true, canInvite: false } };
const requestingWorker: Actor = { organizationRole: 'member', membership: { role: 'worker', accessMode: 'requests', active: true, canInvite: false } };
const formerWorker: Actor = { organizationRole: 'member', membership: { role: 'worker', accessMode: 'requests', active: false, canInvite: false } };
const memberOfOtherGroup: Actor = { organizationRole: 'member', membership: null };

describe('Permisos', () => {
  test('quien no pertenece a la organización no puede nada', () => {
    for (const action of [...ORGANIZATION_ACTIONS, ...GROUP_ADMIN_ACTIONS, ...SELF_ACTIONS, 'request.create'] as const) {
      assert.equal(can(outsider, action, visible), false, action);
    }
  });

  test('el administrador de organización gestiona la organización y todos sus grupos', () => {
    for (const action of [...ORGANIZATION_ACTIONS, ...GROUP_ADMIN_ACTIONS]) {
      assert.equal(can(orgAdmin, action, hidden), true, action);
    }
  });

  test('el administrador de organización sin pertenencia al grupo no tiene calendario propio en él', () => {
    assert.equal(can(orgAdmin, 'calendar.view_own', visible), false);
    assert.equal(can(orgAdmin, 'request.create', visible), false);
  });

  test('el administrador de grupo tiene todas las acciones de la sección 3.A', () => {
    for (const action of GROUP_ADMIN_ACTIONS) {
      assert.equal(can(groupAdmin, action, hidden), true, action);
    }
  });

  test('el administrador de grupo no gestiona la organización ni el plan de empresa', () => {
    for (const action of ORGANIZATION_ACTIONS) {
      assert.equal(can(groupAdmin, action, visible), false, action);
    }
  });

  test('un trabajador consulta lo suyo y no administra', () => {
    for (const action of SELF_ACTIONS) assert.equal(can(readOnlyWorker, action, hidden), true, action);
    for (const action of GROUP_ADMIN_ACTIONS) {
      // Dependen de la configuración del grupo: se prueban aparte.
      if (action === 'calendar.view_collective' || action === 'member.view_list') continue;
      assert.equal(can(readOnlyWorker, action, visible), false, action);
    }
  });

  test('solo la modalidad "con solicitudes" permite solicitar', () => {
    assert.equal(can(readOnlyWorker, 'request.create', visible), false);
    assert.equal(can(requestingWorker, 'request.create', visible), true);
  });

  test('el calendario colectivo depende de lo que permita el administrador', () => {
    assert.equal(can(requestingWorker, 'calendar.view_collective', visible), true);
    assert.equal(can(requestingWorker, 'calendar.view_collective', hidden), false);
    assert.equal(can(groupAdmin, 'calendar.view_collective', hidden), true);
  });

  test('quien ha dejado el grupo ya no actúa en él, pero conserva su historial (decisión A4)', () => {
    assert.equal(can(formerWorker, 'calendar.view_own', visible), false);
    assert.equal(can(formerWorker, 'request.create', visible), false);
    assert.equal(can(formerWorker, 'history.view_own', visible), true);
  });

  test('un administrador de grupo que se fue pierde sus permisos de administración', () => {
    const formerAdmin: Actor = { organizationRole: 'member', membership: { role: 'admin', accessMode: 'requests', active: false, canInvite: false } };
    assert.equal(can(formerAdmin, 'request.resolve', visible), false);
    assert.equal(can(formerAdmin, 'calendar.edit', visible), false);
  });

  test('ser miembro de la organización no da acceso a un grupo ajeno', () => {
    assert.equal(can(memberOfOtherGroup, 'calendar.view_own', visible), false);
    assert.equal(can(memberOfOtherGroup, 'calendar.view_collective', visible), false);
  });
});

describe('Invitaciones', () => {
  const inviter: Actor = { organizationRole: 'member', membership: { role: 'worker', accessMode: 'requests', active: true, canInvite: true } };

  test('invitan los administradores y quien tiene el permiso de invitar (decisión I1)', () => {
    assert.equal(can(orgAdmin, 'member.invite', hidden), true);
    assert.equal(can(groupAdmin, 'member.invite', hidden), true);
    assert.equal(can(inviter, 'member.invite', hidden), true);
    assert.equal(can(requestingWorker, 'member.invite', hidden), false);
  });

  test('quien solo puede invitar no aprueba, no desactiva el enlace ni reparte el permiso (I6, I7, I8)', () => {
    for (const action of ['member.add', 'invitation.revoke', 'invitation.grant', 'request.resolve'] as const) {
      assert.equal(can(inviter, action, hidden), false, action);
      assert.equal(can(groupAdmin, action, hidden), true, action);
      assert.equal(can(orgAdmin, action, hidden), true, action);
    }
  });

  test('quien deja el grupo pierde el permiso de invitar', () => {
    const formerInviter: Actor = { organizationRole: 'member', membership: { role: 'worker', accessMode: 'requests', active: false, canInvite: true } };
    assert.equal(can(formerInviter, 'member.invite', hidden), false);
  });

  test('ser miembro de la organización sin pertenecer al grupo no permite invitar a él', () => {
    assert.equal(can(memberOfOtherGroup, 'member.invite', hidden), false);
  });
});

describe('Lista de miembros (decisión I9)', () => {
  const shown: GroupSettings = { collectiveCalendarVisibleToWorkers: false, membersVisibleToWorkers: true };
  const notShown: GroupSettings = { collectiveCalendarVisibleToWorkers: false, membersVisibleToWorkers: false };

  test('por defecto la ven todos los miembros del grupo', () => {
    for (const actor of [orgAdmin, groupAdmin, readOnlyWorker, requestingWorker]) {
      assert.equal(can(actor, 'member.view_list', shown), true);
    }
  });

  test('si el administrador la oculta, solo la ven los administradores', () => {
    assert.equal(can(orgAdmin, 'member.view_list', notShown), true);
    assert.equal(can(groupAdmin, 'member.view_list', notShown), true);
    assert.equal(can(readOnlyWorker, 'member.view_list', notShown), false);
    assert.equal(can(requestingWorker, 'member.view_list', notShown), false);
  });

  test('no la ve quien no está en el grupo o ya lo dejó', () => {
    assert.equal(can(memberOfOtherGroup, 'member.view_list', shown), false);
    assert.equal(can(formerWorker, 'member.view_list', shown), false);
    assert.equal(can(outsider, 'member.view_list', shown), false);
  });

  test('ocultarla o mostrarla es cosa de los administradores', () => {
    assert.equal(can(groupAdmin, 'group.configure', shown), true);
    assert.equal(can(orgAdmin, 'group.configure', shown), true);
    assert.equal(can(requestingWorker, 'group.configure', shown), false);
  });
});
