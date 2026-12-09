// Roles y permisos.
// Fuente: sección 3 de la especificación y decisión A2 (administrador de
// organización por encima de los administradores de grupo).
// La base de datos aplica el aislamiento entre organizaciones; este módulo
// decide qué puede hacer cada persona dentro de su organización.

export type OrganizationRole = 'org_admin' | 'member';
export type GroupRole = 'admin' | 'worker';
/** Modalidades de acceso del trabajador (sección 3). */
export type AccessMode = 'read_only' | 'requests';

/** Acciones de la organización. Solo el administrador de organización. */
export const ORGANIZATION_ACTIONS = [
  'organization.configure',
  'organization.delete', // borrar la organización con todo lo suyo (decisión A6)
  'organization.members.manage',
  'group.create',
  'group.delete', // borrar un grupo con todo lo suyo (decisión A5)
  'billing.manage', // plan de empresa (decisión G1)
] as const;

/** Acciones del administrador / jefe de grupo (sección 3.A). */
export const GROUP_ADMIN_ACTIONS = [
  'group.configure',
  'member.invite',
  'member.add',
  'member.remove',
  'calendar.edit',
  'roster.generate',
  'vacation.configure',
  'quota.configure',
  'allocation.configure',
  'request.view_all',
  'request.resolve',
  'history.view_all',
  'stats.view',
  'visibility.configure',
  'access.configure',
  'calendar.view_collective',
  'invitation.revoke', // desactivar el enlace del grupo (decisión I6)
  'invitation.grant',  // dar o quitar el permiso de invitar (decisión I8)
  'member.view_list',  // ver quién está en el grupo (decisión I9)
] as const;
// Aprobar o rechazar a quien pide entrar es 'member.add' (decisión I7).

/** Acciones de consulta propia de cualquier miembro activo (sección 3.B). */
export const SELF_ACTIONS = [
  'calendar.view_own',
  'request.view_own',
  'balance.view_own',
  'history.view_own',
] as const;

/** Acciones que dependen de la configuración del grupo o de la modalidad. */
export const CONDITIONAL_ACTIONS = [
  'calendar.view_collective', // si el administrador lo permite
  'request.create',           // solo en modalidad "con solicitudes"
  'member.invite',            // administradores, o quien tenga el permiso de invitar (decisión I1)
  'member.view_list',         // trabajadores, salvo que el administrador lo oculte (decisión I9)
] as const;

export type Action =
  | (typeof ORGANIZATION_ACTIONS)[number]
  | (typeof GROUP_ADMIN_ACTIONS)[number]
  | (typeof SELF_ACTIONS)[number]
  | (typeof CONDITIONAL_ACTIONS)[number];

export interface GroupMembership {
  role: GroupRole;
  accessMode: AccessMode;
  /** false si la persona ya ha dejado el grupo (decisión A4). */
  active: boolean;
  /** Permiso de invitar que un administrador puede dar (decisiones I1 e I8). */
  canInvite: boolean;
}

/** Quién actúa, respecto a una organización y un grupo concretos. */
export interface Actor {
  /** null si no pertenece a la organización del grupo. */
  organizationRole: OrganizationRole | null;
  /** null si no pertenece al grupo. */
  membership: GroupMembership | null;
}

export interface GroupSettings {
  /** El administrador decide si los trabajadores ven el calendario colectivo. */
  collectiveCalendarVisibleToWorkers: boolean;
  /** Los trabajadores ven la lista de miembros del grupo (decisión I9; por defecto, sí). */
  membersVisibleToWorkers: boolean;
}

const has = (list: readonly string[], action: string): boolean => list.includes(action);

/**
 * ¿Puede `actor` realizar `action` sobre el grupo con `settings`?
 * Si la acción es de organización, `settings` no influye.
 */
export function can(actor: Actor, action: Action, settings: GroupSettings): boolean {
  // Fuera de la organización no se puede nada.
  if (actor.organizationRole === null) return false;

  const orgAdmin = actor.organizationRole === 'org_admin';
  const member = actor.membership?.active ? actor.membership : null;
  const groupAdmin = member?.role === 'admin';

  if (has(ORGANIZATION_ACTIONS, action)) return orgAdmin;
  if (has(GROUP_ADMIN_ACTIONS, action) && (orgAdmin || groupAdmin)) return true;

  // Quien dejó el grupo conserva la consulta de su historial (decisión A4).
  if (actor.membership && !actor.membership.active) return action === 'history.view_own';

  if (member === null) return false;
  if (has(SELF_ACTIONS, action)) return true;
  if (action === 'calendar.view_collective') return settings.collectiveCalendarVisibleToWorkers;
  if (action === 'request.create') return member.accessMode === 'requests';
  if (action === 'member.invite') return member.canInvite;
  if (action === 'member.view_list') return settings.membersVisibleToWorkers;
  return false;
}
