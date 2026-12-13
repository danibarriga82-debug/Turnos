import { Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { z } from 'zod';
import { AccessService } from './access.js';
import { DbService } from './db/db.service.js';
import { REQUEST_SELECT, type ShiftRequest } from './requests.controller.js';
import { SWAP_SELECT, type ShiftSwap } from './swaps.controller.js';
import { ZodPipe } from './validation.js';

const PAGE = 30;

const HistoryQuery = z.object({
  /** Solo las de esta persona. Sin ella, quien aprueba ve todo el grupo. */
  userId: z.uuid().optional(),
  /** Con algún día en ese año. */
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
type HistoryQuery = z.infer<typeof HistoryQuery>;

const CompareQuery = z.object({ year: z.coerce.number().int().min(2000).max(2100) });
type CompareQuery = z.infer<typeof CompareQuery>;

export type HistoryEntry =
  | { kind: 'request'; request: ShiftRequest }
  | { kind: 'swap'; swap: ShiftSwap };

/**
 * Solicitudes e intercambios del grupo que la persona puede ver, con el mismo
 * estado para los dos. Cada uno ve los suyos y quien aprueba, los de todos
 * (RLS); de los intercambios de otros, solo los que llegaron a quien aprueba.
 */
const ENTRIES = `SELECT 'request' AS kind, r.id, r.user_id AS user_a, NULL::uuid AS user_b,
         r.start_day AS from_day, r.end_day AS to_day, r.status, r.created_at
    FROM shift_requests r WHERE r.group_id = $1
  UNION ALL
  SELECT 'swap', s.id, s.requester_id, s.partner_id, least(s.day_a, s.day_b), greatest(s.day_a, s.day_b),
         CASE s.status WHEN 'proposed' THEN 'pending' WHEN 'accepted' THEN 'pending' WHEN 'done' THEN 'approved'
                       WHEN 'cancelled' THEN 'cancelled' ELSE 'rejected' END, s.created_at
    FROM shift_swaps s
   WHERE s.group_id = $1
     AND (app.current_user_id() IN (s.requester_id, s.partner_id) OR s.status IN ('accepted', 'done', 'rejected'))`;

/** Histórico de solicitudes e intercambios (R11). */
@Controller('groups/:groupId/history')
export class HistoryController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  /**
   * Comparativa entre empleados (R11b): días pedidos en un año por cada uno y
   * por cada permiso, separando los aprobados de los pendientes. Solo quien aprueba.
   */
  @Get('compare')
  async compare(@Param('groupId', ParseUUIDPipe) groupId: string, @Query(new ZodPipe(CompareQuery)) query: CompareQuery) {
    await this.access.group(groupId);
    const [approver] = await this.db.query<{ ok: boolean }>('SELECT app.can_approve_requests($1) AS ok', [groupId]);
    if (!approver!.ok) throw new ForbiddenException('Solo quien aprueba las solicitudes puede ver la comparativa');

    // Días de cada solicitud que caen en ese año.
    const rows = await this.db.query<{ userId: string; shiftTypeId: string; status: 'pending' | 'approved'; days: number }>(
      `SELECT r.user_id AS "userId", r.shift_type_id AS "shiftTypeId", r.status,
              sum(least(r.end_day, make_date($2, 12, 31)) - greatest(r.start_day, make_date($2, 1, 1)) + 1)::int AS days
         FROM shift_requests r
        WHERE r.group_id = $1 AND r.status IN ('pending', 'approved')
          AND r.start_day <= make_date($2, 12, 31) AND r.end_day >= make_date($2, 1, 1)
        GROUP BY 1, 2, 3`, [groupId, query.year]);
    // Todos los del grupo, aunque no hayan pedido nada, y quienes se fueron pero pidieron ese año.
    const people = await this.db.query<{ id: string; name: string }>(
      `SELECT u.id, u.display_name AS name FROM users u
        WHERE u.id IN (SELECT m.user_id FROM group_memberships m WHERE m.group_id = $1 AND m.left_at IS NULL)
           OR u.id = ANY ($2::uuid[])
        ORDER BY lower(u.display_name)`, [groupId, [...new Set(rows.map((r) => r.userId))]]);
    const types = await this.db.query<{ id: string; name: string; color: string }>(
      'SELECT id, name, color FROM shift_types WHERE id = ANY ($1::uuid[]) ORDER BY sort_order, name',
      [[...new Set(rows.map((r) => r.shiftTypeId))]]);
    const years = await this.db.query<{ year: number }>(
      `SELECT DISTINCT y::int AS year FROM shift_requests r,
              generate_series(extract(year FROM r.start_day)::int, extract(year FROM r.end_day)::int) y
        WHERE r.group_id = $1 AND r.status IN ('pending', 'approved') ORDER BY 1 DESC`, [groupId]);
    return {
      year: query.year,
      years: years.map((y) => y.year),
      types,
      people: people.map((p) => ({
        ...p,
        items: types.map((t) => {
          const days = (status: string) => rows.find((r) => r.userId === p.id && r.shiftTypeId === t.id && r.status === status)?.days ?? 0;
          return { shiftTypeId: t.id, approved: days('approved'), pending: days('pending') };
        }).filter((i) => i.approved + i.pending > 0),
      })),
    };
  }

  @Get()
  async list(@Param('groupId', ParseUUIDPipe) groupId: string, @Query(new ZodPipe(HistoryQuery)) query: HistoryQuery) {
    const group = await this.access.group(groupId);
    const [approver] = await this.db.query<{ ok: boolean }>('SELECT app.can_approve_requests($1) AS ok', [groupId]);
    const canSeeAll = approver!.ok;
    if (!canSeeAll && !group.actor.membership?.active) throw new NotFoundException('Grupo no encontrado');

    // Una de más, para saber si quedan.
    const rows = await this.db.query<{ kind: 'request' | 'swap'; id: string }>(
      `SELECT kind, id FROM (${ENTRIES}) e
        WHERE ($2::uuid IS NULL OR $2 IN (user_a, user_b))
          AND ($3::int IS NULL OR $3 BETWEEN extract(year FROM from_day) AND extract(year FROM to_day))
          AND ($4::text IS NULL OR status = $4)
        ORDER BY from_day DESC, created_at DESC, id LIMIT ${PAGE + 1} OFFSET $5`,
      [groupId, query.userId ?? null, query.year ?? null, query.status ?? null, query.offset]);
    const page = rows.slice(0, PAGE);
    const ids = (kind: string) => page.filter((r) => r.kind === kind).map((r) => r.id);
    const requests = new Map((await this.db.query<ShiftRequest>(
      `${REQUEST_SELECT} WHERE r.id = ANY ($1::uuid[])`, [ids('request')])).map((r) => [r.id, r]));
    const swaps = new Map((await this.db.query<ShiftSwap>(
      `${SWAP_SELECT} WHERE s.id = ANY ($1::uuid[])`, [ids('swap')])).map((s) => [s.id, s]));
    const entries = page.flatMap((r): HistoryEntry[] => {
      const request = requests.get(r.id);
      const swap = swaps.get(r.id);
      return request ? [{ kind: 'request', request }] : swap ? [{ kind: 'swap', swap }] : [];
    });

    // Para los filtros: años y personas con algo en el histórico.
    const years = await this.db.query<{ year: number }>(
      `SELECT DISTINCT y::int AS year
         FROM (${ENTRIES}) e, generate_series(extract(year FROM from_day)::int, extract(year FROM to_day)::int) y
        ORDER BY 1 DESC`, [groupId]);
    // Para filtrar por empleado: todos los del grupo, y quienes ya no están pero tienen algo en el histórico.
    const people = canSeeAll ? await this.db.query<{ id: string; name: string }>(
      `SELECT u.id, u.display_name AS name FROM users u
        WHERE u.id IN (SELECT user_a FROM (${ENTRIES}) a UNION SELECT user_b FROM (${ENTRIES}) b
                       UNION SELECT m.user_id FROM group_memberships m WHERE m.group_id = $1 AND m.left_at IS NULL)
        ORDER BY lower(u.display_name)`, [groupId]) : [];
    // También los turnos y ausencias ya retirados: en el histórico conservan su nombre.
    const types = await this.db.query<{ id: string; name: string }>('SELECT id, name FROM shift_types WHERE group_id = $1', [groupId]);
    return {
      canSeeAll,
      entries,
      hasMore: rows.length > PAGE,
      years: years.map((y) => y.year),
      people,
      typeNames: Object.fromEntries(types.map((t) => [t.id, t.name])),
    };
  }
}
