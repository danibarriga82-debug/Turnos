import { randomBytes } from 'node:crypto';
import {
  Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post,
} from '@nestjs/common';
import { z } from 'zod';
import { AccessService } from './access.js';
import { DbService } from './db/db.service.js';
import { ZodPipe } from './validation.js';

const CanInviteInput = z.object({ canInvite: z.boolean() });
type CanInviteInput = z.infer<typeof CanInviteInput>;

/** Grupos: enlace de invitación, solicitudes para entrar y permiso de invitar (decisiones I1 a I8). */
@Controller('groups/:groupId')
export class GroupsController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  /** El grupo y lo que la persona actual puede hacer en él (para mostrar u ocultar botones). */
  @Get()
  async get(@Param('groupId', ParseUUIDPipe) groupId: string) {
    const group = await this.access.group(groupId);
    const { actor } = group;
    return {
      id: group.id,
      name: group.name,
      organizationId: group.organizationId,
      myRole: actor.membership?.active ? actor.membership.role : null,
      permissions: {
        invite: this.access.can(actor, 'member.invite'),
        revokeInvitation: this.access.can(actor, 'invitation.revoke'),
        resolveJoinRequests: this.access.can(actor, 'member.add'),
        grantInvite: this.access.can(actor, 'invitation.grant'),
      },
    };
  }

  /** Enlace activo del grupo; si no hay ninguno, lo crea (I5). */
  @Get('invitation')
  async invitation(@Param('groupId', ParseUUIDPipe) groupId: string) {
    const group = await this.access.group(groupId);
    this.access.require(group.actor, 'member.invite', 'No tienes permiso para invitar a este grupo');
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
    this.access.require(group.actor, 'invitation.revoke', 'Solo un administrador desactiva el enlace');
    const rows = await this.db.query(
      `UPDATE group_invitations SET revoked_at = now(), revoked_by = app.current_user_id()
        WHERE group_id = $1 AND revoked_at IS NULL RETURNING id`, [groupId]);
    return { revoked: rows.length > 0 };
  }

  /** Solicitudes pendientes, con quién las hace (I7: solo administradores). */
  @Get('join-requests')
  async joinRequests(@Param('groupId', ParseUUIDPipe) groupId: string) {
    const group = await this.access.group(groupId);
    this.access.require(group.actor, 'member.add', 'Solo un administrador gestiona las solicitudes');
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
    this.access.require(group.actor, 'member.add', 'Solo un administrador gestiona las solicitudes');
    const [inGroup] = await this.db.query('SELECT 1 FROM group_join_requests WHERE id = $1 AND group_id = $2', [requestId, groupId]);
    if (!inGroup) throw new NotFoundException('Solicitud no encontrada');
    await this.db.query('SELECT app.resolve_join_request($1, $2)', [requestId, approve]);
    return { status: approve ? 'approved' : 'rejected' };
  }

  /** Miembros activos, para dar o quitar el permiso de invitar (I8). */
  @Get('members')
  async members(@Param('groupId', ParseUUIDPipe) groupId: string) {
    const group = await this.access.group(groupId);
    this.access.require(group.actor, 'invitation.grant');
    return this.db.query(
      `SELECT u.id, u.display_name AS name, u.email, gm.role, gm.access_mode AS "accessMode", gm.can_invite AS "canInvite"
         FROM group_memberships gm JOIN users u ON u.id = gm.user_id
        WHERE gm.group_id = $1 AND gm.left_at IS NULL
        ORDER BY u.display_name`, [groupId]);
  }

  @Patch('members/:userId')
  async setCanInvite(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ZodPipe(CanInviteInput)) body: CanInviteInput,
  ) {
    const group = await this.access.group(groupId);
    this.access.require(group.actor, 'invitation.grant', 'Solo un administrador da el permiso de invitar');
    const [row] = await this.db.query<{ canInvite: boolean }>(
      `UPDATE group_memberships SET can_invite = $3
        WHERE group_id = $1 AND user_id = $2 AND left_at IS NULL
        RETURNING can_invite AS "canInvite"`, [groupId, userId, body.canInvite]);
    if (!row) throw new NotFoundException('Esa persona no está en el grupo');
    return { userId, canInvite: row.canInvite };
  }
}
