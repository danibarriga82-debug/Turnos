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
 *     en el orden que pone el administrador, que puede igualar varios.
 *  2. Después, quien ha librado menos días del
 *     mismo tipo que el pedido (fin de semana, noche, noche de fin de semana
 *     o resto) y/o la antigüedad (cuanto más antigua, antes).
 *  3. Si siguen empatados (R9b), lo que elija el administrador: quien menos
 *     días ha librado en total ese año, o quien menos por el motivo que pide
 *     (los del mismo nivel cuentan como uno; si empatan, los niveles de
 *     debajo). Las vacaciones y las bajas no cuentan para desempatar.
 *
 * Solo cuentan los parámetros que el administrador ha activado.
 */
export const CRITERIA = ['reason', 'weekend', 'night', 'weekend_night', 'other', 'seniority'] as const;
export type Criterion = (typeof CRITERIA)[number];
export const TIEBREAKS = ['total', 'reason', 'none'] as const;
export type Tiebreak = (typeof TIEBREAKS)[number];
export interface Rules {
  criteria: Criterion[];
  /** Con días librados y antigüedad activos, cuál se mira antes. */
  seniorityFirst: boolean;
  /** Si siguen empatados (R9b). */
  tiebreak: Tiebreak;
}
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
  /** Permisos librados ese año, sin vacaciones ni bajas, para desempatar: día y tipo, emparejados. */
  takenDays: string[];
  takenTypes: string[];
}

export interface Ranked {
  requestId: string;
  userId: string;
  userName: string;
  shiftTypeId: string;
  /** Tipo de día que sería para esta persona. */
  kind: DayKind;
  /** Días de ese mismo tipo que ha librado este año; null si no se tiene en cuenta. */
  daysOff: number | null;
  /** null si no se tiene en cuenta. */
  seniority: string | null;
  /** Para desempatar (R9b): días librados en total o por ese motivo, sin vacaciones ni bajas; null sin desempate. */
  taken: { by: 'total' | 'reason'; count: number } | null;
  /** Le tocaría librar según las normas. */
  wins: boolean;
  /** Empata con otros por la última plaza: las normas no deciden. */
  tied: boolean;
}

export function dayKind(weekend: boolean, night: boolean): DayKind {
  return weekend && night ? 'weekend_night' : weekend ? 'weekend' : night ? 'night' : 'other';
}

/**
 * Ordena a quienes piden un día y marca a los que caben en las plazas libres.
 * Si el empate llega a la última plaza, no elige: los marca como empatados.
 * @param isWeekend sábado, domingo o festivo.
 * @param reasonRank posición del motivo (0, vacaciones).
 * @param reasonLevel nivel de preferencia del motivo, aunque no se use el orden (para desempatar por motivo).
 */
export function rank(
  day: string, places: number, candidates: Candidate[], rules: Rules,
  isWeekend: (day: string) => boolean, reasonRank: (shiftTypeId: string) => number,
  reasonLevel: (shiftTypeId: string) => number = reasonRank,
): Ranked[] {
  const active = new Set<Criterion>(rules.criteria);
  // Si las noches de fin de semana no se distinguen, son un fin de semana o una noche más.
  const kindOf = (d: string, night: boolean): DayKind => {
    const kind = dayKind(isWeekend(d), night);
    if (kind !== 'weekend_night' || active.has(kind)) return kind;
    return active.has('weekend') ? 'weekend' : active.has('night') ? 'night' : kind;
  };
  const rows = candidates.map((c) => {
    const kind = kindOf(day, c.night);
    const nights = new Set(c.offNights);
    const daysOff = c.offDays.filter((d) => kindOf(d, nights.has(d)) === kind).length;
    // Días distintos librados por nivel de motivo, para desempatar.
    const byLevel = new Map<number, Set<string>>();
    c.takenDays.forEach((d, i) => {
      const level = reasonLevel(c.takenTypes[i]!);
      byLevel.set(level, (byLevel.get(level) ?? new Set()).add(d));
    });
    const level = reasonLevel(c.shiftTypeId);
    return { ...c, kind, daysOff, reason: reasonRank(c.shiftTypeId), level, byLevel, total: new Set(c.takenDays).size };
  });
  // Por motivo: primero los días de su nivel y, si empatan, los de los niveles de debajo.
  const levels = [...new Set(rows.flatMap((r) => [r.level, ...r.byLevel.keys()]))].sort((a, b) => a - b);
  const ladder = (r: (typeof rows)[number]) => levels.filter((l) => l >= r.level).map((l) => r.byLevel.get(l)?.size ?? 0);
  type Row = (typeof rows)[number];
  // Los días librados solo se comparan si ese tipo de día está activo para todos los que empatan en el motivo.
  const daysCount = (row: Row) => rows.every((o) => o.reason !== row.reason || active.has(o.kind));
  const byDays = (a: Row, b: Row) => (daysCount(a) ? a.daysOff - b.daysOff : 0);
  const bySeniority = (a: Row, b: Row) => (active.has('seniority') ? a.seniority.localeCompare(b.seniority) : 0);
  const byTiebreak = (a: Row, b: Row) => {
    if (rules.tiebreak === 'total') return a.total - b.total;
    if (rules.tiebreak !== 'reason') return 0;
    const [x, y] = [ladder(a), ladder(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
    return 0;
  };
  const compare = (a: Row, b: Row) => a.reason - b.reason
    || (rules.seniorityFirst ? bySeniority(a, b) || byDays(a, b) : byDays(a, b) || bySeniority(a, b))
    || byTiebreak(a, b);
  rows.sort((a, b) => compare(a, b) || a.userName.localeCompare(b.userName, 'es'));

  const lastIn = rows[places - 1];
  const firstOut = rows[places];
  const undecided = lastIn && firstOut && compare(lastIn, firstOut) === 0 ? lastIn : null;
  return rows.map((r, i) => {
    const tied = undecided !== null && compare(r, undecided) === 0;
    return {
      requestId: r.requestId, userId: r.userId, userName: r.userName, shiftTypeId: r.shiftTypeId, kind: r.kind,
      daysOff: daysCount(r) ? r.daysOff : null, seniority: active.has('seniority') ? r.seniority : null,
      taken: rules.tiebreak === 'total' ? { by: 'total', count: r.total }
        : rules.tiebreak === 'reason' ? { by: 'reason', count: r.byLevel.get(r.level)?.size ?? 0 } : null,
      wins: i < places && !tied, tied,
    };
  });
}

/** Sábados, domingos y festivos del grupo (oficiales de su comunidad y locales) entre dos días. */
export async function weekendCheck(db: DbService, group: GroupContext, from: string, to: string): Promise<(day: string) => boolean> {
  const local = await db.query<{ day: string }>(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day FROM group_holidays WHERE group_id = $1 AND day BETWEEN $2::date AND $3::date`,
    [group.id, from, to]);
  const holidays = new Set([...officialHolidays(group.roster.holidayRegion, from, to).map((h) => h.day), ...local.map((h) => h.day)]);
  return (day) => {
    const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
    return dow === 0 || dow === 6 || holidays.has(day);
  };
}

/**
 * Nivel de preferencia de cada permiso, desde 0. Las vacaciones van siempre
 * delante; los que comparten allocation_order están igualados; los que el
 * administrador aún no ha ordenado van al final, cada uno en su nivel.
 */
const LEVEL = `(dense_rank() OVER (ORDER BY system_key IS NOT DISTINCT FROM 'vacation' DESC,
  CASE WHEN system_key IS DISTINCT FROM 'vacation' THEN allocation_order END NULLS LAST,
  CASE WHEN allocation_order IS NULL THEN sort_order END,
  CASE WHEN allocation_order IS NULL THEN id END) - 1)::int`;

/**
 * Posición de cada motivo: vacaciones, 0; los demás según el orden del
 * administrador, o todos igual si no lo usa. `level`, el nivel real, para
 * desempatar por motivo.
 */
async function reasonRanks(db: DbService, groupId: string, ordered: boolean) {
  const types = await db.query<{ id: string; level: number }>(
    `SELECT id, ${LEVEL} AS level FROM shift_types WHERE group_id = $1 AND kind = 'absence'`, [groupId]);
  const levels = new Map(types.map((t) => [t.id, t.level]));
  const level = (id: string) => levels.get(id) ?? types.length;
  return { rank: (id: string) => (ordered ? level(id) : Math.min(level(id), 1)), level };
}

/**
 * Propuesta de reparto de unos días ya llenos (R8): para cada uno, quienes lo
 * piden ordenados y a quién le tocaría. Vacío si el grupo no usa las normas.
 */
export async function allocate(
  db: DbService, group: GroupContext, limit: number, days: { day: string; approved: number }[],
): Promise<Map<string, Ranked[]>> {
  const result = new Map<string, Ranked[]>();
  const [settings] = await db.query<Rules & { enabled: boolean }>(
    `SELECT allocation_enabled AS enabled, allocation_criteria AS criteria, allocation_seniority_first AS "seniorityFirst",
            allocation_tiebreak AS tiebreak FROM groups WHERE id = $1`, [group.id]);
  if (!settings?.enabled || days.length === 0) return result;
  const years = days.map((d) => d.day.slice(0, 4)).sort();
  const isWeekend = await weekendCheck(db, group, `${years[0]}-01-01`, `${years[years.length - 1]}-12-31`);
  const reasons = await reasonRanks(db, group.id, settings.criteria.includes('reason'));
  for (const { day, approved } of days) {
    const candidates = await db.query<Candidate>(
      `SELECT request_id AS "requestId", user_id AS "userId", user_name AS "userName", shift_type_id AS "shiftTypeId",
              to_char(seniority, 'YYYY-MM-DD') AS seniority, night,
              ARRAY(SELECT to_char(d, 'YYYY-MM-DD') FROM unnest(off_days) d) AS "offDays",
              ARRAY(SELECT to_char(d, 'YYYY-MM-DD') FROM unnest(off_nights) d) AS "offNights",
              ARRAY(SELECT to_char(d, 'YYYY-MM-DD') FROM unnest(taken_days) WITH ORDINALITY AS x(d, i) ORDER BY i) AS "takenDays",
              taken_types::text[] AS "takenTypes"
         FROM app.allocation_candidates($1, $2::date)`, [group.id, day]);
    result.set(day, rank(day, Math.max(0, limit - approved), candidates, settings, isWeekend, reasons.rank, reasons.level));
  }
  return result;
}

/**
 * Cómo se decide quién libra (R9c), para que lo vea todo el grupo: el límite,
 * si se usan las normas, qué cuenta y el orden de los permisos (por niveles,
 * sin las vacaciones, que van siempre primero).
 */
export async function publicRules(db: DbService, groupId: string) {
  const [g] = await db.query<{ dailyLimit: number | null } & Rules & { enabled: boolean }>(
    `SELECT daily_off_limit AS "dailyLimit", allocation_enabled AS enabled, allocation_criteria AS criteria,
            allocation_seniority_first AS "seniorityFirst", allocation_tiebreak AS tiebreak FROM groups WHERE id = $1`, [groupId]);
  const types = await db.query<{ name: string; level: number; vacation: boolean }>(
    `SELECT name, ${LEVEL} AS level, system_key IS NOT DISTINCT FROM 'vacation' AS vacation FROM shift_types
      WHERE group_id = $1 AND kind = 'absence' AND archived_at IS NULL AND requestable ORDER BY level, sort_order, name`, [groupId]);
  const levels = new Map<number, string[]>();
  for (const t of types) if (!t.vacation) levels.set(t.level, [...(levels.get(t.level) ?? []), t.name]);
  const order = [...levels.entries()].sort(([x], [y]) => x - y).map(([, names]) => names);
  return { ...g!, order };
}

const SettingsInput = z.object({
  enabled: z.boolean(),
  criteria: z.array(z.enum(CRITERIA)).max(CRITERIA.length),
  seniorityFirst: z.boolean(),
  /** Si siguen empatados (R9b). Sin él, se queda como estaba. */
  tiebreak: z.enum(TIEBREAKS).optional(),
  /** Permisos por niveles de preferencia: los de un mismo nivel valen igual (las vacaciones van siempre delante). */
  order: z.array(z.array(z.uuid()).min(1).max(100)).max(100)
    .refine((levels) => new Set(levels.flat()).size === levels.flat().length, 'Un permiso no puede estar en dos niveles'),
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
    const [settings] = await this.db.query<Rules & { enabled: boolean }>(
      `SELECT allocation_enabled AS enabled, allocation_criteria AS criteria, allocation_seniority_first AS "seniorityFirst",
            allocation_tiebreak AS tiebreak FROM groups WHERE id = $1`, [groupId]);
    const order = await this.db.query<{ id: string; name: string; vacation: boolean; level: number }>(
      `SELECT id, name, system_key IS NOT DISTINCT FROM 'vacation' AS vacation, ${LEVEL} AS level FROM shift_types
        WHERE group_id = $1 AND kind = 'absence' AND archived_at IS NULL AND requestable
        ORDER BY level, sort_order, name`, [groupId]);
    const people = await this.db.query<{ userId: string; name: string; seniority: string | null; joinedAt: string; profileDate: string | null }>(
      `SELECT m.user_id AS "userId", u.display_name AS name, to_char(m.seniority_date, 'YYYY-MM-DD') AS seniority,
              to_char(m.joined_at, 'YYYY-MM-DD') AS "joinedAt",
              -- La fecha de ingreso que la persona puso en su perfil (U1).
              to_char(p.start_date, 'YYYY-MM-DD') AS "profileDate"
         FROM group_memberships m JOIN users u ON u.id = m.user_id
         LEFT JOIN profiles p ON p.user_id = m.user_id
        WHERE m.group_id = $1 AND m.left_at IS NULL AND m.works ORDER BY u.display_name`, [groupId]);
    return { ...settings!, order, people };
  }

  @Put()
  async set(@Param('groupId', ParseUUIDPipe) groupId: string, @Body(new ZodPipe(SettingsInput)) body: SettingsInput) {
    await this.requireAdmin(groupId);
    await this.db.query(
      `UPDATE groups SET allocation_enabled = $2, allocation_criteria = $3, allocation_seniority_first = $4,
              allocation_tiebreak = coalesce($5, allocation_tiebreak) WHERE id = $1`,
      [groupId, body.enabled, body.criteria, body.seniorityFirst, body.tiebreak ?? null]);
    await this.db.query(
      `UPDATE shift_types SET allocation_order = ($3::int[])[array_position($2::uuid[], id)]
        WHERE group_id = $1 AND kind = 'absence'`,
      [groupId, body.order.flat(), body.order.flatMap((level, i) => level.map(() => i + 1))]);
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
