import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { can, type AccessMode, type Action, type Actor, type GroupRole, type OrganizationRole } from '@turnos/domain';
import { DbService } from './db/db.service.js';

export interface GroupContext {
  id: string;
  name: string;
  organizationId: string;
  actor: Actor;
}

// Aún no hay configuración de grupo guardada: solo afecta a calendar.view_collective,
// que llegará con el cuadrante (fase 2).
const DEFAULT_GROUP_SETTINGS = { collectiveCalendarVisibleToWorkers: false };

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
    }>(
      `SELECT g.id, g.name, g.organization_id, om.role AS org_role,
              gm.role AS group_role, gm.access_mode, gm.left_at IS NULL AS active, gm.can_invite
         FROM groups g
         LEFT JOIN organization_memberships om ON om.organization_id = g.organization_id AND om.user_id = app.current_user_id()
         LEFT JOIN group_memberships gm ON gm.group_id = g.id AND gm.user_id = app.current_user_id()
        WHERE g.id = $1`, [groupId]);
    if (!row) throw new NotFoundException('Grupo no encontrado');
    const membership = row.group_role && row.access_mode
      ? { role: row.group_role, accessMode: row.access_mode, active: row.active === true, canInvite: row.can_invite === true }
      : null;
    return { id: row.id, name: row.name, organizationId: row.organization_id, actor: { organizationRole: row.org_role, membership } };
  }

  can(actor: Actor, action: Action): boolean {
    return can(actor, action, DEFAULT_GROUP_SETTINGS);
  }

  require(actor: Actor, action: Action, message = 'No tienes permiso para esta acción'): void {
    if (!this.can(actor, action)) throw new ForbiddenException(message);
  }
}
