import { Controller, Get, NotFoundException, Param, Post, type PipeTransform } from '@nestjs/common';
import { DbService } from './db/db.service.js';

/** Un código de invitación tiene forma de base64url; cualquier otra cosa no existe. */
class TokenPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(value)) throw new NotFoundException('La invitación no existe o ya no está activa');
    return value;
  }
}

/** Lo que hace quien abre un enlace de invitación (decisión I4). */
@Controller('invitations/:token')
export class InvitationsController {
  constructor(private readonly db: DbService) {}

  /** A qué grupo y organización pediría entrar. */
  @Get()
  async preview(@Param('token', TokenPipe) token: string) {
    const [row] = await this.db.query(
      `SELECT group_id AS "groupId", group_name AS "groupName", organization_name AS "organizationName",
              already_member AS "alreadyMember", request_pending AS "requestPending"
         FROM app.invitation_preview($1)`, [token]);
    return row;
  }

  /** Pide entrar. Queda pendiente hasta que un administrador lo apruebe. */
  @Post('join')
  async join(@Param('token', TokenPipe) token: string) {
    const [row] = await this.db.query<{ id: string }>('SELECT app.request_to_join($1) AS id', [token]);
    return { requestId: row?.id, status: 'pending' as const };
  }
}
