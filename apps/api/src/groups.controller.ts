import { randomBytes } from 'node:crypto';
import {
  Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put,
} from '@nestjs/common';
import { z } from 'zod';
import { AccessService } from './access.js';
import { DbService } from './db/db.service.js';
import { REGIONS, type Region } from './holidays-es.js';
import { photoUrl } from './profile.controller.js';
import { ZodPipe } from './validation.js';

const CanInviteInput = z.object({ canInvite: z.boolean() });
type CanInviteInput = z.infer<typeof CanInviteInput>;
const SettingsInput = z.object({
  membersVisibleToWorkers: z.boolean().optional(),   // I9
  collectiveRosterVisible: z.boolean().optional(),   // C5
  absenceReasonVisible: z.boolean().optional(),      // F1
  shiftAndAbsenceSameDay: z.boolean().optional(),    // C4
  rosterMode: z.enum(['individual', 'shared']).optional(), // O2
  holidaysVisible: z.boolean().optional(),           // H1
  // Comunidad de los festivos; null = solo los de toda España.
  holidayRegion: z.enum(Object.keys(REGIONS) as [Region, ...Region[]]).nullable().optional(),
  restCheck: z.boolean().optional(),                 // B2
  minRestHours: z.number().min(0).max(48).multipleOf(0.5).optional(),
  maxWeekHours: z.number().min(1).max(168).multipleOf(0.5).optional(),
  // Funciones del grupo (A11): apagadas, desaparecen del menú.
  requestsEnabled: z.boolean().optional(),
  swapsEnabled: z.boolean().optional(),
  balancesEnabled: z.boolean().optional(),
});
type SettingsInput = z.infer<typeof SettingsInput>;

/** Grupos: enlace de invitación, solicitudes para entrar y permiso de invitar, lista de miembros y configuración (decisiones I1 a I12). */
const WorksInput = z.object({ works: z.boolean() });
type WorksInput = z.infer<typeof WorksInput>;

@Controller('groups/:groupId')
export class GroupsController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  /** El grupo y lo que la persona actual puede hacer en él (para mostrar u ocultar botones). */
  @Get()
  async get(@Param('groupId', ParseUUIDPipe) groupId: string) {
    const group = await this.access.group(groupId);
    const { actor } = group;
    const [features] = await this.db.query<{ swapsEnabled: boolean; requestsEnabled: boolean; balancesEnabled: boolean }>(
      `SELECT swaps_enabled AS "swapsEnabled", requests_enabled AS "requestsEnabled", balances_enabled AS "balancesEnabled"
         FROM groups WHERE id = $1`, [groupId]);
    // Además de organizar, trabaja en el grupo (A10).
    const iWork = (await this.db.query<{ works: boolean }>(
      `SELECT works FROM group_memberships WHERE group_id = $1 AND user_id = app.current_user_id() AND left_at IS NULL`,
      [groupId]))[0]?.works ?? false;
    return {
      id: group.id,
      name: group.name,
      organizationId: group.organizationId,
      // Foto de la organización (U2), para la cabecera de las pantallas del grupo.
      organizationPhoto: photoUrl((await this.db.query<{ photo: Buffer }>(
        'SELECT photo FROM organization_photos WHERE organization_id = $1', [group.organizationId]))[0]?.photo),
      myRole: actor.membership?.active ? actor.membership.role : null,
      // Administra la organización: gestiona el grupo aunque no sea miembro (A2).
      myOrganizationAdmin: actor.organizationRole === 'org_admin',
      iWork,
      settings: {
        membersVisibleToWorkers: group.settings.membersVisibleToWorkers,
        collectiveRosterVisible: group.settings.collectiveCalendarVisibleToWorkers,
        ...group.roster,
      },
      // Funciones del grupo (A11): intercambios (R10), pedir días y saldos.
      ...features,
      permissions: {
        invite: this.access.can(group, 'member.invite'),
        revokeInvitation: this.access.can(group, 'invitation.revoke'),
        resolveJoinRequests: this.access.can(group, 'member.add'),
        grantInvite: this.access.can(group, 'invitation.grant'),
        viewMembers: this.access.can(group, 'member.view_list'),
        configure: this.access.can(group, 'group.configure'),
        delete: this.access.can(group, 'group.delete'),
        editRoster: this.access.can(group, 'calendar.edit'),
        viewCollectiveRoster: this.access.can(group, 'calendar.view_collective'),
        createRequest: iWork && features!.requestsEnabled && this.access.can(group, 'request.create'),
        resolveRequests: (await this.db.query<{ ok: boolean }>('SELECT app.can_approve_requests($1) AS ok', [groupId]))[0]?.ok ?? false,
      },
    };
  }

  /**
   * Borrar el grupo (A5): solo el administrador de la organización. Se borra
   * todo lo del grupo (cuadrante, turnos, ciclos, festivos, invitaciones);
   * queda el registro de auditoría. No se puede deshacer.
   */
  @Delete()
  async remove(@Param('groupId', ParseUUIDPipe) groupId: string) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'group.delete', 'Solo el administrador de la organización puede borrar un grupo');
    const rows = await this.db.query(`DELETE FROM groups WHERE id = $1 RETURNING id`, [groupId]);
    if (rows.length === 0) throw new NotFoundException('Grupo no encontrado');
    return { deleted: true };
  }

  /** Configuración del grupo: lista de miembros (I9), cuadrante colectivo (C5), motivo de las ausencias (F1) y turno con ausencia el mismo día (C4). */
  @Patch('settings')
  async updateSettings(@Param('groupId', ParseUUIDPipe) groupId: string, @Body(new ZodPipe(SettingsInput)) body: SettingsInput) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'group.configure', 'Solo un administrador cambia la configuración del grupo');
    const [row] = await this.db.query<Record<string, boolean | string | number | null>>(
      `UPDATE groups SET
         members_visible_to_workers = coalesce($2, members_visible_to_workers),
         collective_roster_visible  = coalesce($3, collective_roster_visible),
         absence_reason_visible     = coalesce($4, absence_reason_visible),
         shift_and_absence_same_day = coalesce($5, shift_and_absence_same_day),
         roster_mode                = coalesce($6, roster_mode),
         holidays_visible           = coalesce($7, holidays_visible),
         holiday_region             = CASE WHEN $8 THEN $9 ELSE holiday_region END,
         rest_check_enabled         = coalesce($10, rest_check_enabled),
         min_rest_hours             = coalesce($11, min_rest_hours),
         max_week_hours             = coalesce($12, max_week_hours),
         requests_enabled           = coalesce($13, requests_enabled),
         swaps_enabled              = coalesce($14, swaps_enabled),
         balances_enabled           = coalesce($15, balances_enabled)
       WHERE id = $1
       RETURNING members_visible_to_workers AS "membersVisibleToWorkers", collective_roster_visible AS "collectiveRosterVisible",
                 absence_reason_visible AS "absenceReasonVisible", shift_and_absence_same_day AS "shiftAndAbsenceSameDay",
                 roster_mode AS "rosterMode", holidays_visible AS "holidaysVisible", holiday_region AS "holidayRegion",
                 rest_check_enabled AS "restCheck", min_rest_hours::float8 AS "minRestHours", max_week_hours::float8 AS "maxWeekHours",
                 requests_enabled AS "requestsEnabled", swaps_enabled AS "swapsEnabled", balances_enabled AS "balancesEnabled"`,
      [groupId, body.membersVisibleToWorkers ?? null, body.collectiveRosterVisible ?? null,
        body.absenceReasonVisible ?? null, body.shiftAndAbsenceSameDay ?? null, body.rosterMode ?? null,
        body.holidaysVisible ?? null, body.holidayRegion !== undefined, body.holidayRegion ?? null,
        body.restCheck ?? null, body.minRestHours ?? null, body.maxWeekHours ?? null,
        body.requestsEnabled ?? null, body.swapsEnabled ?? null, body.balancesEnabled ?? null]);
    return row;
  }

  /** Enlace activo del grupo; si no hay ninguno, lo crea (I5). */
  @Get('invitation')
  async invitation(@Param('groupId', ParseUUIDPipe) groupId: string) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'member.invite', 'No tienes permiso para invitar a este grupo');
    await this.db.query(
      `INSERT INTO group_invitations (organization_id, group_id, token, created_by)
       VALUES ($1, $2, $3, app.current_user_id())
       ON CONFLICT (group_id) WHERE revoked_at IS NULL DO NOTHING`,
      [group.organizationId, groupId, randomBytes(24).toString('base64url')]);
    const [row] = await this.db.query<{ token: string; createdAt: Date }>(
      'SELECT token, created_at AS "createdAt" FROM group_invitations WHERE group_id = $1 AND revoked_at IS NULL', [groupId]);
    return row;
  }

  /** Desactiva el enlace (I6). Las solicitudes ya hechas siguen pendientes. */
  @Post('invitation/revoke')
  @HttpCode(200)
  async revoke(@Param('groupId', ParseUUIDPipe) groupId: string) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'invitation.revoke', 'Solo un administrador desactiva el enlace');
    const rows = await this.db.query(
      `UPDATE group_invitations SET revoked_at = now(), revoked_by = app.current_user_id()
        WHERE group_id = $1 AND revoked_at IS NULL RETURNING id`, [groupId]);
    return { revoked: rows.length > 0 };
  }

  /** Solicitudes pendientes, con quién las hace (I7: solo administradores). */
  @Get('join-requests')
  async joinRequests(@Param('groupId', ParseUUIDPipe) groupId: string) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'member.add', 'Solo un administrador gestiona las solicitudes');
    return this.db.query(
      `SELECT id, user_id AS "userId", display_name AS name, email, created_at AS "createdAt"
         FROM app.pending_join_requests($1)`, [groupId]);
  }

  @Post('join-requests/:requestId/approve')
  @HttpCode(200)
  approve(@Param('groupId', ParseUUIDPipe) groupId: string, @Param('requestId', ParseUUIDPipe) requestId: string) {
    return this.resolve(groupId, requestId, true);
  }

  @Post('join-requests/:requestId/reject')
  @HttpCode(200)
  reject(@Param('groupId', ParseUUIDPipe) groupId: string, @Param('requestId', ParseUUIDPipe) requestId: string) {
    return this.resolve(groupId, requestId, false);
  }

  private async resolve(groupId: string, requestId: string, approve: boolean) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'member.add', 'Solo un administrador gestiona las solicitudes');
    const [inGroup] = await this.db.query('SELECT 1 FROM group_join_requests WHERE id = $1 AND group_id = $2', [requestId, groupId]);
    if (!inGroup) throw new NotFoundException('Solicitud no encontrada');
    await this.db.query('SELECT app.resolve_join_request($1, $2)', [requestId, approve]);
    return { status: approve ? 'approved' : 'rejected' };
  }

  /**
   * Miembros activos (I9). Todos ven nombre y papel; los administradores
   * ven además el correo y el permiso de invitar, para gestionarlo (I8).
   */
  @Get('members')
  async members(@Param('groupId', ParseUUIDPipe) groupId: string) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'member.view_list', 'El administrador ha ocultado la lista de miembros');
    const rows = await this.db.query<{
      id: string; name: string; email: string; role: string; organizationAdmin: boolean; accessMode: string; canInvite: boolean;
    }>(
      `SELECT u.id, u.display_name AS name, u.email, gm.role, (om.role = 'org_admin') AS "organizationAdmin",
              gm.access_mode AS "accessMode", gm.can_invite AS "canInvite"
         FROM group_memberships gm JOIN users u ON u.id = gm.user_id
         JOIN organization_memberships om ON om.organization_id = gm.organization_id AND om.user_id = gm.user_id
        WHERE gm.group_id = $1 AND gm.left_at IS NULL
        ORDER BY u.display_name`, [groupId]);
    if (this.access.can(group, 'invitation.grant')) return rows;
    return rows.map(({ id, name, role, organizationAdmin }) => ({ id, name, role, organizationAdmin }));
  }

  /** Quien administra elige si también trabaja en el grupo o solo lo organiza (A10). */
  @Put('me/works')
  async setIWork(@Param('groupId', ParseUUIDPipe) groupId: string, @Body(new ZodPipe(WorksInput)) body: WorksInput) {
    await this.access.group(groupId);
    await this.db.query('SELECT app.set_i_work($1, $2)', [groupId, body.works]);
    return this.get(groupId);
  }

  /**
   * Quitar a una persona del grupo (A9). Lo hecho en el grupo se queda (A4);
   * lo pendiente se anula. Puede volver con una invitación.
   */
  @Delete('members/:userId')
  async removeMember(@Param('groupId', ParseUUIDPipe) groupId: string, @Param('userId', ParseUUIDPipe) userId: string) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'member.remove', 'Solo un administrador quita a personas del grupo');
    await this.db.query('SELECT app.remove_group_member($1, $2)', [groupId, userId]);
    return { removed: true };
  }

  @Patch('members/:userId')
  async setCanInvite(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ZodPipe(CanInviteInput)) body: CanInviteInput,
  ) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'invitation.grant', 'Solo un administrador da el permiso de invitar');
    const [row] = await this.db.query<{ canInvite: boolean }>(
      `UPDATE group_memberships SET can_invite = $3
        WHERE group_id = $1 AND user_id = $2 AND left_at IS NULL
        RETURNING can_invite AS "canInvite"`, [groupId, userId, body.canInvite]);
    if (!row) throw new NotFoundException('Esa persona no está en el grupo');
    return { userId, canInvite: row.canInvite };
  }
}
