import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { AccessService, type GroupContext } from './access.js';
import { allocate, publicRules, type Ranked } from './allocation.js';
import { balancesOf, type BalanceItem } from './balances.controller.js';
import { DbService } from './db/db.service.js';
import { ZodPipe } from './validation.js';

const Day = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, 'día en formato AAAA-MM-DD');
const Note = z.string().trim().max(200).optional();

const CreateInput = z.object({ shiftTypeId: z.uuid(), from: Day, to: Day, note: Note });
type CreateInput = z.infer<typeof CreateInput>;
const ResolveInput = z.object({ note: Note });
type ResolveInput = z.infer<typeof ResolveInput>;
const SettingsInput = z.object({
  /** Personas que pueden librar el mismo día (R6); null, sin límite. */
  dailyLimit: z.number().int().min(1).max(999).nullable(),
  /** Los miembros ven quién ha pedido días (R7). */
  visibleToMembers: z.boolean(),
});
type SettingsInput = z.infer<typeof SettingsInput>;
const DelegationInput = z.object({ enabled: z.boolean(), delegateId: z.uuid().nullable() });
type DelegationInput = z.infer<typeof DelegationInput>;

export interface ShiftRequest {
  id: string;
  userId: string;
  userName: string;
  shiftTypeId: string;
  from: string;
  to: string;
  note: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  createdAt: string;
  resolvedAt: string | null;
  resolvedByName: string | null;
  resolutionNote: string | null;
  /**
   * Solo en las pendientes: días que descontaría (R4) y el saldo de esa
   * ausencia el año en que empieza, si lleva saldo (R3).
   */
  days?: number;
  balance?: Omit<BalanceItem, 'shiftTypeId'> | null;
  /** Solo en las pendientes, para quien aprueba: días que superan el límite del grupo (R6). */
  fullDays?: DayLoad[];
}

/** Ocupación de un día (R6): personas que ya libran y las que lo han pedido. */
export interface DayLoad {
  day: string; approved: number; pending: number;
  /** Límite del grupo, en los días que lo superan. */
  limit?: number;
  /** Si el grupo usa las normas de reparto (R8): quienes lo piden, ordenados, y a quién le tocaría. */
  ranking?: Ranked[];
}

/** Una línea de «quién ha pedido» (R7). El motivo de salud no llega a los compañeros. */
export interface BoardEntry {
  id: string; userId: string; userName: string; shiftTypeId: string | null; from: string; to: string; status: 'pending' | 'approved';
}

export const REQUEST_SELECT = `SELECT r.id, r.user_id AS "userId", u.display_name AS "userName", r.shift_type_id AS "shiftTypeId",
  to_char(r.start_day, 'YYYY-MM-DD') AS "from", to_char(r.end_day, 'YYYY-MM-DD') AS "to", r.note, r.status,
  r.created_at AS "createdAt", r.resolved_at AS "resolvedAt", rb.display_name AS "resolvedByName", r.resolution_note AS "resolutionNote"
  FROM shift_requests r
  JOIN users u ON u.id = r.user_id
  LEFT JOIN users rb ON rb.id = r.resolved_by`;

/** Solicitudes de los trabajadores (fase 4, decisiones R1 y R2). */
@Controller('groups/:groupId/requests')
export class RequestsController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  /**
   * Lo que la persona ve de las solicitudes del grupo: las suyas y, si puede
   * aprobar, las pendientes de los demás y las últimas resueltas. A los
   * administradores les llega también cómo está la delegación (R2).
   */
  @Get()
  async list(@Param('groupId', ParseUUIDPipe) groupId: string) {
    const group = await this.access.group(groupId);
    const admin = this.access.can(group, 'request.resolve');
    const canApprove = await this.canApprove(groupId);
    const mine = await this.db.query<ShiftRequest>(
      `${REQUEST_SELECT} WHERE r.group_id = $1 AND r.user_id = app.current_user_id() ORDER BY r.created_at DESC LIMIT 100`, [groupId]);
    const pending = canApprove ? await this.db.query<ShiftRequest>(
      // Quien aprueba resuelve las de todos, también las suyas.
      `${REQUEST_SELECT} WHERE r.group_id = $1 AND r.status = 'pending'
        ORDER BY r.start_day, r.created_at`, [groupId]) : [];
    const recent = canApprove ? await this.db.query<ShiftRequest>(
      `${REQUEST_SELECT} WHERE r.group_id = $1 AND r.status IN ('approved', 'rejected')
        ORDER BY r.resolved_at DESC LIMIT 50`, [groupId]) : [];
    await this.withBalances(groupId, [...pending, ...mine.filter((r) => r.status === 'pending')]);
    const [settings] = await this.db.query<{ dailyLimit: number | null; visibleToMembers: boolean }>(
      `SELECT daily_off_limit AS "dailyLimit", requests_visible_to_members AS "visibleToMembers" FROM groups WHERE id = $1`, [groupId]);
    if (canApprove && settings!.dailyLimit !== null) await this.withFullDays(group, settings!.dailyLimit, pending);
    const board = await this.db.query<BoardEntry>(
      `SELECT id, user_id AS "userId", user_name AS "userName", shift_type_id AS "shiftTypeId",
              to_char(start_day, 'YYYY-MM-DD') AS "from", to_char(end_day, 'YYYY-MM-DD') AS "to", status
         FROM app.group_requests_board($1)`, [groupId]);
    const [delegation] = admin ? await this.db.query<{ enabled: boolean; delegateId: string | null; delegateName: string | null }>(
      `SELECT g.delegation_enabled AS enabled, g.approval_delegate_id AS "delegateId", u.display_name AS "delegateName"
         FROM groups g LEFT JOIN users u ON u.id = g.approval_delegate_id WHERE g.id = $1`, [groupId]) : [];
    return {
      canRequest: this.access.can(group, 'request.create'),
      canApprove,
      mine,
      pending,
      recent,
      board,
      settings: admin ? settings! : null,
      delegation: delegation ?? null,
      /** Cómo se decide quién libra si un día lo piden más de los que caben (R9c): lo ve todo el grupo. */
      rules: await publicRules(this.db, groupId),
    };
  }

  /** Pedir un turno o una ausencia de un día a otro (R1). */
  @Post()
  async create(@Param('groupId', ParseUUIDPipe) groupId: string, @Body(new ZodPipe(CreateInput)) body: CreateInput) {
    const [row] = await this.db.query<{ id: string }>(
      'SELECT app.create_shift_request($1, $2, $3::date, $4::date, $5) AS id',
      [groupId, body.shiftTypeId, body.from, body.to, body.note ?? null]);
    const created = await this.get(groupId, row!.id);
    await this.withBalances(groupId, [created]);
    return created;
  }

  /** Anular una solicitud propia que sigue pendiente. */
  @Post(':requestId/cancel')
  @HttpCode(200)
  async cancel(@Param('groupId', ParseUUIDPipe) groupId: string, @Param('requestId', ParseUUIDPipe) requestId: string) {
    await this.db.query('SELECT app.cancel_shift_request($1)', [requestId]);
    return this.get(groupId, requestId);
  }

  @Post(':requestId/approve')
  @HttpCode(200)
  approve(@Param('groupId', ParseUUIDPipe) groupId: string, @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body(new ZodPipe(ResolveInput)) body: ResolveInput) {
    return this.resolve(groupId, requestId, true, body.note);
  }

  @Post(':requestId/reject')
  @HttpCode(200)
  reject(@Param('groupId', ParseUUIDPipe) groupId: string, @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body(new ZodPipe(ResolveInput)) body: ResolveInput) {
    return this.resolve(groupId, requestId, false, body.note);
  }

  /** Límite diario (R6) y si los miembros ven quién ha pedido (R7). */
  @Put('settings')
  async setSettings(@Param('groupId', ParseUUIDPipe) groupId: string, @Body(new ZodPipe(SettingsInput)) body: SettingsInput) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'request.resolve', 'Solo un administrador del grupo configura las solicitudes');
    await this.db.query('UPDATE groups SET daily_off_limit = $2, requests_visible_to_members = $3 WHERE id = $1',
      [groupId, body.dailyLimit, body.visibleToMembers]);
    return body;
  }

  /**
   * Delegar la aprobación (R2): el administrador elige a un miembro del grupo
   * que aprueba mientras la delegación está activa.
   */
  @Put('delegation')
  async setDelegation(@Param('groupId', ParseUUIDPipe) groupId: string, @Body(new ZodPipe(DelegationInput)) body: DelegationInput) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'request.resolve', 'Solo un administrador del grupo delega la aprobación');
    if (body.enabled && !body.delegateId) {
      throw new BadRequestException('Elige quién aprobará las solicitudes');
    }
    if (body.delegateId) {
      const [member] = await this.db.query(
        'SELECT 1 FROM group_memberships WHERE group_id = $1 AND user_id = $2 AND left_at IS NULL', [groupId, body.delegateId]);
      if (!member) throw new BadRequestException('Esa persona no pertenece al grupo');
    }
    await this.db.query(
      'UPDATE groups SET delegation_enabled = $2, approval_delegate_id = $3 WHERE id = $1',
      [groupId, body.enabled, body.delegateId]);
    return (await this.list(groupId)).delegation;
  }

  private async resolve(groupId: string, requestId: string, approve: boolean, note: string | undefined) {
    await this.db.query('SELECT app.resolve_shift_request($1, $2, $3)', [requestId, approve, note ?? null]);
    return this.get(groupId, requestId);
  }

  /** Añade a las solicitudes pendientes los días que descontarían y el saldo de quien pide. */
  private async withBalances(groupId: string, requests: ShiftRequest[]): Promise<void> {
    const cache = new Map<string, Awaited<ReturnType<typeof balancesOf>>>();
    for (const r of requests) {
      const year = Number(r.from.slice(0, 4));
      const key = `${r.userId}:${year}`;
      if (!cache.has(key)) cache.set(key, await balancesOf(this.db, groupId, year, r.userId));
      const item = cache.get(key)!.find((b) => b.shiftTypeId === r.shiftTypeId);
      const [row] = await this.db.query<{ days: number }>(
        'SELECT app.request_days($1, $2, $3::date, $4::date) AS days', [groupId, r.userId, r.from, r.to]);
      r.days = row?.days ?? 0;
      r.balance = item ? { allowed: item.allowed, adjusted: item.adjusted, used: item.used, pending: item.pending, remaining: item.remaining } : null;
    }
  }

  /** Marca en cada solicitud pendiente los días en que, con todo lo pedido, se pasa del límite (R6). */
  private async withFullDays(group: GroupContext, limit: number, requests: ShiftRequest[]): Promise<void> {
    if (requests.length === 0) return;
    const groupId = group.id;
    const from = requests.reduce((m, r) => (r.from < m ? r.from : m), requests[0]!.from);
    const to = requests.reduce((m, r) => (r.to > m ? r.to : m), requests[0]!.to);
    const load = await this.db.query<DayLoad>(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, approved, pending FROM app.day_off_load($1, $2::date, $3::date)`, [groupId, from, to]);
    const full = load.filter((d) => d.pending > 0 && d.approved + d.pending > limit);
    const ranking = await allocate(this.db, group, limit, full);
    for (const d of full) {
      d.limit = limit;
      const r = ranking.get(d.day);
      if (r) d.ranking = r;
    }
    for (const r of requests) {
      r.fullDays = full.filter((d) => d.day >= r.from && d.day <= r.to);
    }
  }

  private async canApprove(groupId: string): Promise<boolean> {
    const [row] = await this.db.query<{ ok: boolean }>('SELECT app.can_approve_requests($1) AS ok', [groupId]);
    return row?.ok ?? false;
  }

  private async get(groupId: string, requestId: string): Promise<ShiftRequest> {
    const [row] = await this.db.query<ShiftRequest>(`${REQUEST_SELECT} WHERE r.id = $1 AND r.group_id = $2`, [requestId, groupId]);
    if (!row) throw new NotFoundException('Solicitud no encontrada');
    return row;
  }
}
