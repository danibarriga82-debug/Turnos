import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { z } from 'zod';
import { AccessService, type GroupContext } from './access.js';
import { DbService } from './db/db.service.js';
import { officialHolidays } from './holidays-es.js';
import { ZodPipe } from './validation.js';

/**
 * Normas de reparto (R8, R9): cuando un día hay más solicitudes que plazas,
 * la app ordena a quienes lo pidieron y marca a quién le tocaría. Decide el
 * administrador.
 *
 *  1. Primero el motivo: las vacaciones siempre delante; los demás permisos,
 *     en el orden que pone el administrador.
 *  2. Después, según el criterio del grupo: quien ha librado menos días del
 *     mismo tipo que el pedido (fin de semana, noche, noche de fin de semana
 *     o resto) y/o la antigüedad (cuanto más antigua, antes).
 */
export const RULES = ['days_off', 'days_off_then_seniority', 'seniority_then_days_off', 'seniority'] as const;
export type AllocationRule = (typeof RULES)[number];
/** Tipo de día (R9). Los festivos cuentan como fin de semana. */
export type DayKind = 'weekend' | 'night' | 'weekend_night' | 'other';

export interface Candidate {
  requestId: string;
  userId: string;
  userName: string;
  shiftTypeId: string;
  /** AAAA-MM-DD: la fecha de antigüedad o, sin ella, la de entrada en el grupo. */
  seniority: string;
  /** Si ese día tenía turno de noche. */
  night: boolean;
  /** Días que ha librado ese año, sin contar el disputado. */
  offDays: string[];
  /** De ellos, los que eran de noche. */
  offNights: string[];
}

export interface Ranked {
  requestId: string;
  userId: string;
  userName: string;
  shiftTypeId: string;
  /** Tipo de día que sería para esta persona. */
  kind: DayKind;
  /** Días de ese mismo tipo que ha librado este año. */
  daysOff: number;
  seniority: string;
  /** Le tocaría librar según las normas. */
  wins: boolean;
}

export function dayKind(weekend: boolean, night: boolean): DayKind {
  return weekend && night ? 'weekend_night' : weekend ? 'weekend' : night ? 'night' : 'other';
}

/**
 * Ordena a quienes piden un día y marca a los que caben en las plazas libres.
 * @param isWeekend sábado, domingo o festivo.
 * @param reasonRank posición del motivo (0, vacaciones).
 */
export function rank(
  day: string, places: number, candidates: Candidate[], rule: AllocationRule,
  isWeekend: (day: string) => boolean, reasonRank: (shiftTypeId: string) => number,
): Ranked[] {
  const weekend = isWeekend(day);
  const rows = candidates.map((c) => {
    const kind = dayKind(weekend, c.night);
    const nights = new Set(c.offNights);
    const daysOff = c.offDays.filter((d) => dayKind(isWeekend(d), nights.has(d)) === kind).length;
    return { ...c, kind, daysOff, reason: reasonRank(c.shiftTypeId) };
  });
  const byDays = (a: (typeof rows)[number], b: (typeof rows)[number]) => a.daysOff - b.daysOff;
  const bySeniority = (a: (typeof rows)[number], b: (typeof rows)[number]) => a.seniority.localeCompare(b.seniority);
  const criteria = {
    days_off: [byDays],
    days_off_then_seniority: [byDays, bySeniority],
    seniority_then_days_off: [bySeniority, byDays],
    seniority: [bySeniority],
  }[rule];
  rows.sort((a, b) => {
    if (a.reason !== b.reason) return a.reason - b.reason;
    for (const compare of criteria) {
      const r = compare(a, b);
      if (r !== 0) return r;
    }
    return a.userName.localeCompare(b.userName, 'es');
  });
  return rows.map((r, i) => ({
    requestId: r.requestId, userId: r.userId, userName: r.userName, shiftTypeId: r.shiftTypeId,
    kind: r.kind, daysOff: r.daysOff, seniority: r.seniority, wins: i < places,
  }));
}

/** Sábados, domingos y festivos del grupo (oficiales de su comunidad y locales) entre dos días. */
async function weekendCheck(db: DbService, group: GroupContext, from: string, to: string): Promise<(day: string) => boolean> {
  const local = await db.query<{ day: string }>(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day FROM group_holidays WHERE group_id = $1 AND day BETWEEN $2::date AND $3::date`,
    [group.id, from, to]);
  const holidays = new Set([...officialHolidays(group.roster.holidayRegion, from, to).map((h) => h.day), ...local.map((h) => h.day)]);
  return (day) => {
    const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
    return dow === 0 || dow === 6 || holidays.has(day);
  };
}

/** Posición de cada motivo: vacaciones, 0; los demás según el orden del administrador. */
async function reasonRanks(db: DbService, groupId: string): Promise<(shiftTypeId: string) => number> {
  const types = await db.query<{ id: string }>(
    `SELECT id FROM shift_types WHERE group_id = $1 AND kind = 'absence'
      ORDER BY system_key IS NOT DISTINCT FROM 'vacation' DESC, allocation_order NULLS LAST, sort_order, name`, [groupId]);
  const position = new Map(types.map((t, i) => [t.id, i]));
  return (id) => position.get(id) ?? types.length;
}

/**
 * Propuesta de reparto de unos días ya llenos (R8): para cada uno, quienes lo
 * piden ordenados y a quién le tocaría. Vacío si el grupo no usa las normas.
 */
export async function allocate(
  db: DbService, group: GroupContext, limit: number, days: { day: string; approved: number }[],
): Promise<Map<string, Ranked[]>> {
  const result = new Map<string, Ranked[]>();
  const [settings] = await db.query<{ enabled: boolean; rule: AllocationRule }>(
    'SELECT allocation_enabled AS enabled, allocation_rule AS rule FROM groups WHERE id = $1', [group.id]);
  if (!settings?.enabled || days.length === 0) return result;
  const years = days.map((d) => d.day.slice(0, 4)).sort();
  const isWeekend = await weekendCheck(db, group, `${years[0]}-01-01`, `${years[years.length - 1]}-12-31`);
  const reasonRank = await reasonRanks(db, group.id);
  for (const { day, approved } of days) {
    const candidates = await db.query<Candidate>(
      `SELECT request_id AS "requestId", user_id AS "userId", user_name AS "userName", shift_type_id AS "shiftTypeId",
              to_char(seniority, 'YYYY-MM-DD') AS seniority, night,
              ARRAY(SELECT to_char(d, 'YYYY-MM-DD') FROM unnest(off_days) d) AS "offDays",
              ARRAY(SELECT to_char(d, 'YYYY-MM-DD') FROM unnest(off_nights) d) AS "offNights"
         FROM app.allocation_candidates($1, $2::date)`, [group.id, day]);
    result.set(day, rank(day, Math.max(0, limit - approved), candidates, settings.rule, isWeekend, reasonRank));
  }
  return result;
}

const SettingsInput = z.object({
  enabled: z.boolean(),
  rule: z.enum(RULES),
  /** Permisos en orden de preferencia (las vacaciones van siempre delante). */
  order: z.array(z.uuid()).max(100),
});
type SettingsInput = z.infer<typeof SettingsInput>;
const SeniorityInput = z.object({ seniority: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, 'día en formato AAAA-MM-DD').nullable() });
type SeniorityInput = z.infer<typeof SeniorityInput>;

/** Configuración de las normas de reparto, solo para los administradores del grupo. */
@Controller('groups/:groupId/allocation')
export class AllocationController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  @Get()
  async get(@Param('groupId', ParseUUIDPipe) groupId: string) {
    await this.requireAdmin(groupId);
    const [settings] = await this.db.query<{ enabled: boolean; rule: AllocationRule }>(
      'SELECT allocation_enabled AS enabled, allocation_rule AS rule FROM groups WHERE id = $1', [groupId]);
    const order = await this.db.query<{ id: string; name: string; vacation: boolean }>(
      `SELECT id, name, system_key IS NOT DISTINCT FROM 'vacation' AS vacation FROM shift_types
        WHERE group_id = $1 AND kind = 'absence' AND archived_at IS NULL AND requestable
        ORDER BY system_key IS NOT DISTINCT FROM 'vacation' DESC, allocation_order NULLS LAST, sort_order, name`, [groupId]);
    const people = await this.db.query<{ userId: string; name: string; seniority: string | null; joinedAt: string }>(
      `SELECT m.user_id AS "userId", u.display_name AS name, to_char(m.seniority_date, 'YYYY-MM-DD') AS seniority,
              to_char(m.joined_at, 'YYYY-MM-DD') AS "joinedAt"
         FROM group_memberships m JOIN users u ON u.id = m.user_id
        WHERE m.group_id = $1 AND m.left_at IS NULL ORDER BY u.display_name`, [groupId]);
    return { ...settings!, order, people };
  }

  @Put()
  async set(@Param('groupId', ParseUUIDPipe) groupId: string, @Body(new ZodPipe(SettingsInput)) body: SettingsInput) {
    await this.requireAdmin(groupId);
    await this.db.query('UPDATE groups SET allocation_enabled = $2, allocation_rule = $3 WHERE id = $1', [groupId, body.enabled, body.rule]);
    await this.db.query(
      `UPDATE shift_types SET allocation_order = array_position($2::uuid[], id)
        WHERE group_id = $1 AND kind = 'absence'`, [groupId, body.order]);
    return this.get(groupId);
  }

  /** Fecha de antigüedad de una persona; null, la de entrada en el grupo. */
  @Put('people/:userId')
  async setSeniority(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ZodPipe(SeniorityInput)) body: SeniorityInput,
  ) {
    await this.requireAdmin(groupId);
    const rows = await this.db.query(
      `UPDATE group_memberships SET seniority_date = $3::date WHERE group_id = $1 AND user_id = $2 AND left_at IS NULL RETURNING user_id`,
      [groupId, userId, body.seniority]);
    if (rows.length === 0) throw new NotFoundException('Esa persona no está en el grupo');
    return { userId, seniority: body.seniority };
  }

  private async requireAdmin(groupId: string): Promise<void> {
    const group = await this.access.group(groupId);
    this.access.require(group, 'request.resolve', 'Solo un administrador del grupo configura las normas de reparto');
  }
}
