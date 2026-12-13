import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { AccessService } from './access.js';
import { DbService } from './db/db.service.js';
import { ZodPipe } from './validation.js';

const YearQuery = z.object({ year: z.coerce.number().int().min(2000).max(2100) });
type YearQuery = z.infer<typeof YearQuery>;
const SettingsInput = z.object({ counts: z.enum(['work_days', 'calendar_days']) });
type SettingsInput = z.infer<typeof SettingsInput>;
const AllowanceInput = z.object({
  shiftTypeId: z.uuid(),
  year: z.number().int().min(2000).max(2100),
  /** null: vuelve a los días del grupo. */
  days: z.number().int().min(0).max(366).nullable(),
});
type AllowanceInput = z.infer<typeof AllowanceInput>;

export interface BalanceItem {
  shiftTypeId: string;
  /** Días que tiene ese año (los del grupo, o los ajustados a la persona). */
  allowed: number;
  /** Si es una cantidad ajustada solo a esta persona. */
  adjusted: boolean;
  used: number;
  /** Días pedidos en solicitudes pendientes. */
  pending: number;
  /** allowed − used − pending. Puede ser negativo si se pasa. */
  remaining: number;
}

/** Saldos de un año: por persona, de cada ausencia con días al año (R3, R4). */
export async function balancesOf(db: DbService, groupId: string, year: number, userId?: string) {
  const rows = await db.query<{ userId: string; shiftTypeId: string; allowed: number; adjusted: boolean; used: number; pending: number }>(
    `SELECT b.user_id AS "userId", b.shift_type_id AS "shiftTypeId", b.allowed, b.adjusted, b.used, b.pending
       FROM app.group_balances($1, $2) b
      WHERE $3::uuid IS NULL OR b.user_id = $3`, [groupId, year, userId ?? null]);
  return rows.map((r) => ({ ...r, remaining: r.allowed - r.used - r.pending }));
}

@Controller('groups/:groupId/balances')
export class BalancesController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  /** Saldos del año: cada uno ve el suyo; los administradores, el de todo el grupo. */
  @Get()
  async list(@Param('groupId', ParseUUIDPipe) groupId: string, @Query(new ZodPipe(YearQuery)) { year }: YearQuery) {
    const group = await this.access.group(groupId);
    const admin = this.access.can(group, 'quota.configure');
    if (!admin && !group.actor.membership?.active) throw new ForbiddenException('No perteneces a este grupo');
    const [settings] = await this.db.query<{ counts: 'work_days' | 'calendar_days'; enabled: boolean }>(
      'SELECT balance_counts AS counts, balances_enabled AS enabled FROM groups WHERE id = $1', [groupId]);
    // Saldos apagados en el grupo (A11): solo quien administra los sigue viendo.
    if (!admin && !settings!.enabled) throw new ForbiddenException('En este grupo no se usan los saldos de días');
    const people = await this.db.query<{ userId: string; name: string }>(
      `SELECT gm.user_id AS "userId", u.display_name AS name
         FROM group_memberships gm JOIN users u ON u.id = gm.user_id
        WHERE gm.group_id = $1 AND gm.left_at IS NULL AND gm.works AND ($2 OR gm.user_id = app.current_user_id())
        ORDER BY gm.user_id <> app.current_user_id(), lower(u.display_name)`, [groupId, admin]);
    const items = await balancesOf(this.db, groupId, year);
    return {
      year,
      counts: settings!.counts,
      canConfigure: admin,
      people: people.map((p) => ({ ...p, items: items.filter((i) => i.userId === p.userId).map(({ userId: _, ...i }) => i) })),
    };
  }

  /** Qué días descuenta una ausencia en el grupo (R4). */
  @Put('settings')
  async setSettings(@Param('groupId', ParseUUIDPipe) groupId: string, @Body(new ZodPipe(SettingsInput)) body: SettingsInput) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'quota.configure', 'Solo un administrador configura los saldos');
    await this.db.query('UPDATE groups SET balance_counts = $2 WHERE id = $1', [groupId, body.counts]);
    return { counts: body.counts };
  }

  /** Otra cantidad de días para una persona un año (R3); null vuelve a la del grupo. */
  @Put(':userId')
  async setAllowance(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ZodPipe(AllowanceInput)) body: AllowanceInput,
  ) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'quota.configure', 'Solo un administrador configura los saldos');
    const [type] = await this.db.query<{ ok: boolean }>(
      `SELECT kind = 'absence' AND annual_days IS NOT NULL AS ok FROM shift_types WHERE id = $1 AND group_id = $2`,
      [body.shiftTypeId, groupId]);
    if (!type?.ok) throw new BadRequestException('Esa ausencia no tiene días al año en este grupo');
    const [member] = await this.db.query(
      'SELECT 1 FROM group_memberships WHERE group_id = $1 AND user_id = $2 AND left_at IS NULL', [groupId, userId]);
    if (!member) throw new BadRequestException('Esa persona no pertenece al grupo');
    if (body.days === null) {
      await this.db.query(
        'DELETE FROM member_allowances WHERE group_id = $1 AND user_id = $2 AND shift_type_id = $3 AND year = $4',
        [groupId, userId, body.shiftTypeId, body.year]);
    } else {
      await this.db.query(
        `INSERT INTO member_allowances (organization_id, group_id, user_id, shift_type_id, year, days)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (group_id, user_id, shift_type_id, year) DO UPDATE SET days = EXCLUDED.days`,
        [group.organizationId, groupId, userId, body.shiftTypeId, body.year, body.days]);
    }
    const [item] = (await balancesOf(this.db, groupId, body.year, userId)).filter((i) => i.shiftTypeId === body.shiftTypeId);
    return item;
  }
}
