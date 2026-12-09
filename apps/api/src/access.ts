import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { can, type AccessMode, type Action, type Actor, type GroupRole, type GroupSettings, type OrganizationRole } from '@turnos/domain';
import { DbService } from './db/db.service.js';
import type { Region } from './holidays-es.js';

export interface GroupContext {
  id: string;
  name: string;
  organizationId: string;
  actor: Actor;
  settings: GroupSettings;
  /** Ajustes del cuadrante que no deciden permisos (F1, C4). */
  roster: {
    absenceReasonVisible: boolean; shiftAndAbsenceSameDay: boolean; rosterMode: 'individual' | 'shared';
    /** Festivos (H1): marcarlos y de qué comunidad. */
    holidaysVisible: boolean; holidayRegion: Region | null;
    /** Descansos y horas (B2): avisar, descanso mínimo entre turnos y máximo por semana, en horas. */
    restCheck: boolean; minRestHours: number; maxWeekHours: number;
  };
}

// Fuera de un grupo concreto (acciones de organización) la configuración no influye.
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
      members_visible: boolean; collective_visible: boolean; reason_visible: boolean; mix_allowed: boolean; roster_mode: 'individual' | 'shared';
      holidays_visible: boolean; holiday_region: Region | null;
      rest_check_enabled: boolean; min_rest_hours: string; max_week_hours: string;
    }>(
      `SELECT g.id, g.name, g.organization_id, g.members_visible_to_workers AS members_visible,
              g.collective_roster_visible AS collective_visible, g.absence_reason_visible AS reason_visible,
              g.shift_and_absence_same_day AS mix_allowed, g.roster_mode, g.holidays_visible, g.holiday_region,
              g.rest_check_enabled, g.min_rest_hours, g.max_week_hours, om.role AS org_role,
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
      settings: { collectiveCalendarVisibleToWorkers: row.collective_visible, membersVisibleToWorkers: row.members_visible },
      roster: { absenceReasonVisible: row.reason_visible, shiftAndAbsenceSameDay: row.mix_allowed, rosterMode: row.roster_mode,
        holidaysVisible: row.holidays_visible, holidayRegion: row.holiday_region,
        restCheck: row.rest_check_enabled, minRestHours: Number(row.min_rest_hours), maxWeekHours: Number(row.max_week_hours) },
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
