import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { can, type AccessMode, type Action, type Actor, type GroupRole, type GroupSettings, type OrganizationRole } from '@turnos/domain';
import { DbService } from './db/db.service.js';

export interface GroupContext {
  id: string;
  name: string;
  organizationId: string;
  actor: Actor;
  settings: GroupSettings;
}

// Fuera de un grupo concreto (acciones de organización) la configuración no influye.
// El calendario colectivo aún no se guarda: llegará con el cuadrante (fase 2).
const NO_GROUP_SETTINGS: GroupSettings = { collectiveCalendarVisibleToWorkers: false, membersVisibleToWorkers: false };

/**
 * Quién es la persona actual respecto a una organización o un grupo, y si
 * puede hacer una acción (con @turnos/domain). Si no pertenece, responde
 * 404: no se revela si existe algo ajeno.
 */
@Injectable()
export class AccessService {
  constructor(private readonly db: DbService) {}

  async organizationActor(orgId: string): Promise<Actor> {
    const [row] = await this.db.query<{ role: OrganizationRole }>(
      'SELECT role FROM organization_memberships WHERE organization_id = $1 AND user_id = app.current_user_id()', [orgId]);
    if (!row) throw new NotFoundException('Organización no encontrada');
    return { organizationRole: row.role, membership: null };
  }

  async group(groupId: string): Promise<GroupContext> {
    const [row] = await this.db.query<{
      id: string; name: string; organization_id: string; org_role: OrganizationRole | null;
      group_role: GroupRole | null; access_mode: AccessMode | null; active: boolean | null; can_invite: boolean | null;
      members_visible: boolean;
    }>(
      `SELECT g.id, g.name, g.organization_id, g.members_visible_to_workers AS members_visible, om.role AS org_role,
              gm.role AS group_role, gm.access_mode, gm.left_at IS NULL AS active, gm.can_invite
         FROM groups g
         LEFT JOIN organization_memberships om ON om.organization_id = g.organization_id AND om.user_id = app.current_user_id()
         LEFT JOIN group_memberships gm ON gm.group_id = g.id AND gm.user_id = app.current_user_id()
        WHERE g.id = $1`, [groupId]);
    if (!row) throw new NotFoundException('Grupo no encontrado');
    const membership = row.group_role && row.access_mode
      ? { role: row.group_role, accessMode: row.access_mode, active: row.active === true, canInvite: row.can_invite === true }
      : null;
    return {
      id: row.id, name: row.name, organizationId: row.organization_id,
      actor: { organizationRole: row.org_role, membership },
      settings: { collectiveCalendarVisibleToWorkers: false, membersVisibleToWorkers: row.members_visible },
    };
  }

  /** Recibe el grupo (con su configuración) o, para acciones de organización, solo quién actúa. */
  can(subject: GroupContext | Actor, action: Action): boolean {
    return 'actor' in subject
      ? can(subject.actor, action, subject.settings)
      : can(subject, action, NO_GROUP_SETTINGS);
  }

  require(subject: GroupContext | Actor, action: Action, message = 'No tienes permiso para esta acción'): void {
    if (!this.can(subject, action)) throw new ForbiddenException(message);
  }
}
