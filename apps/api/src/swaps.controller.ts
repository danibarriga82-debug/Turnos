import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { AccessService } from './access.js';
import { DbService } from './db/db.service.js';
import { ZodPipe } from './validation.js';

const Day = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, 'día en formato AAAA-MM-DD');
const Note = z.string().trim().max(200).optional();
const ProposeInput = z.object({ partnerId: z.uuid(), dayA: Day, dayB: Day, note: Note });
type ProposeInput = z.infer<typeof ProposeInput>;
const ResolveInput = z.object({ note: Note });
type ResolveInput = z.infer<typeof ResolveInput>;
const SettingsInput = z.object({ enabled: z.boolean(), needsApproval: z.boolean() });
type SettingsInput = z.infer<typeof SettingsInput>;

/** Intercambio de turnos (R10): quien propone da su turno del día A por el del compañero del día B. */
export interface ShiftSwap {
  id: string;
  requesterId: string;
  requesterName: string;
  partnerId: string;
  partnerName: string;
  dayA: string;
  dayB: string;
  /** Turno que tenía cada uno cada día al proponerlo; null, ninguno. */
  requesterA: string | null;
  partnerA: string | null;
  requesterB: string | null;
  partnerB: string | null;
  note: string | null;
  status: 'proposed' | 'accepted' | 'done' | 'declined' | 'rejected' | 'cancelled';
  resolvedByName: string | null;
  resolutionNote: string | null;
}

export const SWAP_SELECT = `SELECT s.id, s.requester_id AS "requesterId", ur.display_name AS "requesterName",
  s.partner_id AS "partnerId", up.display_name AS "partnerName",
  to_char(s.day_a, 'YYYY-MM-DD') AS "dayA", to_char(s.day_b, 'YYYY-MM-DD') AS "dayB",
  s.requester_a AS "requesterA", s.partner_a AS "partnerA", s.requester_b AS "requesterB", s.partner_b AS "partnerB",
  s.note, s.status, rb.display_name AS "resolvedByName", s.resolution_note AS "resolutionNote"
  FROM shift_swaps s
  JOIN users ur ON ur.id = s.requester_id
  JOIN users up ON up.id = s.partner_id
  LEFT JOIN users rb ON rb.id = s.resolved_by`;
const IS_MINE = 'app.current_user_id() IN (s.requester_id, s.partner_id)';

/** Intercambios de turno entre compañeros. */
@Controller('groups/:groupId/swaps')
export class SwapsController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  /** Lo que la persona ve: los suyos y, si puede aprobar, los que esperan visto bueno y los últimos resueltos. */
  @Get()
  async list(@Param('groupId', ParseUUIDPipe) groupId: string) {
    const group = await this.access.group(groupId);
    const [row] = await this.db.query<{ enabled: boolean; needsApproval: boolean; rosterVisible: boolean; canApprove: boolean }>(
      `SELECT swaps_enabled AS enabled, swaps_need_approval AS "needsApproval",
              collective_roster_visible AS "rosterVisible", app.can_approve_requests(id) AS "canApprove"
         FROM groups WHERE id = $1`, [groupId]);
    if (!row || (!group.actor.membership?.active && !row.canApprove)) throw new NotFoundException('Grupo no encontrado');
    // Quien solo organiza el grupo no hace intercambios (A10).
    const works = (await this.db.query<{ works: boolean }>(
      'SELECT works FROM group_memberships WHERE group_id = $1 AND user_id = app.current_user_id() AND left_at IS NULL',
      [groupId]))[0]?.works ?? false;
    const canPropose = row.enabled && row.rosterVisible && works && this.access.can(group, 'request.create');
    const partners = canPropose ? await this.db.query<{ id: string; name: string }>(
      `SELECT u.id, u.display_name AS name FROM group_memberships m JOIN users u ON u.id = m.user_id
        WHERE m.group_id = $1 AND m.left_at IS NULL AND m.works AND m.access_mode = 'requests' AND m.user_id <> app.current_user_id()
        ORDER BY lower(u.display_name)`, [groupId]) : [];
    const mine = await this.db.query<ShiftSwap>(
      `${SWAP_SELECT} WHERE s.group_id = $1 AND ${IS_MINE}
        ORDER BY s.status IN ('proposed', 'accepted') DESC, s.created_at DESC LIMIT 50`, [groupId]);
    const others = row.canApprove ? await this.db.query<ShiftSwap>(
      `(${SWAP_SELECT} WHERE s.group_id = $1 AND NOT ${IS_MINE} AND s.status = 'accepted' ORDER BY s.created_at)
       UNION ALL
       (${SWAP_SELECT} WHERE s.group_id = $1 AND NOT ${IS_MINE} AND s.status IN ('done', 'rejected') ORDER BY s.resolved_at DESC LIMIT 20)`,
      [groupId]) : [];
    return {
      ...row,
      canPropose,
      canConfigure: this.access.can(group, 'group.configure'),
      partners,
      mine,
      pending: others.filter((s) => s.status === 'accepted'),
      recent: others.filter((s) => s.status !== 'accepted'),
    };
  }

  @Post()
  async propose(@Param('groupId', ParseUUIDPipe) groupId: string, @Body(new ZodPipe(ProposeInput)) body: ProposeInput) {
    const [row] = await this.db.query<{ id: string }>(
      'SELECT app.propose_swap($1, $2, $3::date, $4::date, $5) AS id',
      [groupId, body.partnerId, body.dayA, body.dayB, body.note ?? null]);
    return this.get(groupId, row!.id);
  }

  /** Activar los intercambios y decidir si necesitan el visto bueno de un administrador. */
  @Put('settings')
  async setSettings(@Param('groupId', ParseUUIDPipe) groupId: string, @Body(new ZodPipe(SettingsInput)) body: SettingsInput) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'group.configure', 'Solo un administrador del grupo configura los intercambios');
    await this.db.query('UPDATE groups SET swaps_enabled = $2, swaps_need_approval = $3 WHERE id = $1',
      [groupId, body.enabled, body.needsApproval]);
    return body;
  }

  @Post(':swapId/accept')
  @HttpCode(200)
  accept(@Param('groupId', ParseUUIDPipe) groupId: string, @Param('swapId', ParseUUIDPipe) swapId: string) {
    return this.run(groupId, swapId, 'SELECT app.respond_swap($1, true)');
  }

  @Post(':swapId/decline')
  @HttpCode(200)
  decline(@Param('groupId', ParseUUIDPipe) groupId: string, @Param('swapId', ParseUUIDPipe) swapId: string) {
    return this.run(groupId, swapId, 'SELECT app.respond_swap($1, false)');
  }

  @Post(':swapId/cancel')
  @HttpCode(200)
  cancel(@Param('groupId', ParseUUIDPipe) groupId: string, @Param('swapId', ParseUUIDPipe) swapId: string) {
    return this.run(groupId, swapId, 'SELECT app.cancel_swap($1)');
  }

  @Post(':swapId/approve')
  @HttpCode(200)
  approve(
    @Param('groupId', ParseUUIDPipe) groupId: string, @Param('swapId', ParseUUIDPipe) swapId: string,
    @Body(new ZodPipe(ResolveInput)) body: ResolveInput,
  ) {
    return this.run(groupId, swapId, 'SELECT app.resolve_swap($1, true, $2)', body.note ?? null);
  }

  @Post(':swapId/reject')
  @HttpCode(200)
  reject(
    @Param('groupId', ParseUUIDPipe) groupId: string, @Param('swapId', ParseUUIDPipe) swapId: string,
    @Body(new ZodPipe(ResolveInput)) body: ResolveInput,
  ) {
    return this.run(groupId, swapId, 'SELECT app.resolve_swap($1, false, $2)', body.note ?? null);
  }

  /** Comprueba que el intercambio es de este grupo y visible, y ejecuta la acción. */
  private async run(groupId: string, swapId: string, sql: string, ...args: unknown[]): Promise<ShiftSwap> {
    await this.get(groupId, swapId);
    await this.db.query(sql, [swapId, ...args]);
    return this.get(groupId, swapId);
  }

  private async get(groupId: string, swapId: string): Promise<ShiftSwap> {
    const [row] = await this.db.query<ShiftSwap>(`${SWAP_SELECT} WHERE s.id = $1 AND s.group_id = $2`, [swapId, groupId]);
    if (!row) throw new NotFoundException('Intercambio no encontrado');
    return row;
  }
}
