import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { AccessService } from './access.js';
import { DbService } from './db/db.service.js';
import { groupHolidays } from './holidays.controller.js';
import { addDays, mondayOf, restWarnings, type RestWarning, type TimedType } from './rest-check.js';
import { SHIFT_TYPE_SELECT, withAbbreviations, type ShiftType } from './shift-types.controller.js';
import { ZodPipe } from './validation.js';

const Month = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/, 'mes en formato AAAA-MM');
const Day = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, 'día en formato AAAA-MM-DD');

// Periodo que se pide: un mes, o desde un día hasta otro (semana, mes o año: V1).
const MAX_DAYS = 400;
const PeriodQuery = z.union([
  z.object({ month: Month }).transform(({ month }) => {
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
    return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
  }),
  z.object({ from: Day, to: Day }).refine(({ from, to }) => {
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    return days >= 0 && days < MAX_DAYS;
  }, { message: `el periodo va de «from» a «to», como mucho ${MAX_DAYS} días` }),
]);
type PeriodQuery = z.infer<typeof PeriodQuery>;

// Un día: nada (Libre, C2), un turno o una ausencia, o los dos si el grupo lo permite (C4).
const DayInput = z.object({ shiftTypeIds: z.array(z.uuid()).max(2) });
type DayInput = z.infer<typeof DayInput>;
const PlaceholderInput = z.object({ name: z.string().trim().min(1).max(40) });
type PlaceholderInput = z.infer<typeof PlaceholderInput>;
const PlaceholderUpdate = z.object({ name: z.string().trim().min(1).max(40).optional(), archived: z.literal(true).optional() });
type PlaceholderUpdate = z.infer<typeof PlaceholderUpdate>;
const ReplaceInput = z.object({ userId: z.uuid(), from: Day });
type ReplaceInput = z.infer<typeof ReplaceInput>;

/**
 * De quién es una asignación: una persona, un empleado ficticio (O4) o el
 * grupo entero (el «turno del grupo», O2). source dice de dónde sale:
 * 'personal', 'group' (turno del grupo que le toca a un miembro), 'placeholder' o 'plan'.
 */
export interface RosterAssignment {
  userId: string | null;
  placeholderId: string | null;
  day: string;
  shiftTypeId: string;
  source: 'personal' | 'group' | 'placeholder' | 'plan';
}

type Owner = { userId: string } | { placeholderId: string } | 'group';

/** Cuadrante del grupo (decisiones C1 a C5, F1, V1 y O1 a O5). */
@Controller('groups/:groupId/roster')
export class RosterController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  /**
   * El periodo (?month=AAAA-MM o ?from=…&to=…) que la persona puede ver: las personas que salen y sus asignaciones.
   * Las ausencias de los compañeros llegan ya como «Libre» cuando toca (F1). Los
   * ficticios y el turno del grupo solo llegan a los administradores (O5).
   */
  @Get()
  async period(@Param('groupId', ParseUUIDPipe) groupId: string, @Query(new ZodPipe(PeriodQuery)) { from, to }: PeriodQuery) {
    const group = await this.access.group(groupId);
    // Los administradores (también el de la organización, aunque no sea miembro) ven el colectivo.
    const collective = this.access.can(group, 'calendar.view_collective');
    if (!collective) this.access.require(group, 'calendar.view_own', 'No perteneces a este grupo');
    const admin = this.access.can(group, 'calendar.edit');

    const members = await this.db.query<{ id: string; name: string }>(
      `SELECT u.id, u.display_name AS name
         FROM group_memberships gm JOIN users u ON u.id = gm.user_id
        WHERE gm.group_id = $1 AND gm.left_at IS NULL AND gm.works AND ($2 OR gm.user_id = app.current_user_id())
        ORDER BY gm.user_id <> app.current_user_id(), lower(u.display_name)`, [groupId, collective]);
    const assignments = await this.db.query<RosterAssignment>(
      `SELECT user_id AS "userId", placeholder_id AS "placeholderId", to_char(day, 'YYYY-MM-DD') AS day,
              shift_type_id AS "shiftTypeId", source
         FROM app.group_roster($1, $2::date, $3::date)
        ORDER BY day`, [groupId, from, to]);
    // Ficticios en uso, y los retirados que aún tienen días en el periodo (RLS: solo administradores).
    const placeholders = admin ? await this.db.query<{ id: string; name: string; archived: boolean }>(
      `SELECT p.id, p.name, p.archived_at IS NOT NULL AS archived FROM roster_placeholders p
        WHERE p.group_id = $1 AND (p.archived_at IS NULL OR EXISTS (
          SELECT 1 FROM roster_assignments a WHERE a.placeholder_id = p.id AND a.day BETWEEN $2::date AND $3::date))
        ORDER BY p.created_at`, [groupId, from, to]) : [];
    // Los tipos en uso, y los retirados que aún aparecen en el periodo.
    const used = [...new Set(assignments.map((a) => a.shiftTypeId))];
    const types: ShiftType[] = await withAbbreviations(this.db, groupId, await this.db.query<Omit<ShiftType, 'abbr'>>(
      `${SHIFT_TYPE_SELECT} WHERE group_id = $1 AND (archived_at IS NULL OR id = ANY ($2::uuid[]))
       ORDER BY kind DESC, sort_order, name`, [groupId, used]));
    // Festivos del periodo, si el grupo los marca (H1).
    const holidays = await groupHolidays(this.db, group, from, to);
    // Avisos de descansos y horas (B2), solo para quien cambia el cuadrante.
    const warnings = admin && group.roster.restCheck ? await this.warnings(groupId, group.roster, from, to) : [];
    // Todos los ficticios retirados que aún guardan algún día, en cualquier fecha: para poder borrarlos del todo.
    const retired = admin ? await this.db.query<{ id: string; name: string; archived: boolean }>(
      `SELECT p.id, p.name, true AS archived FROM roster_placeholders p
        WHERE p.group_id = $1 AND p.archived_at IS NOT NULL
          AND EXISTS (SELECT 1 FROM roster_assignments a WHERE a.placeholder_id = p.id)
        ORDER BY p.name`, [groupId]) : [];
    return { from, to, members, placeholders, retired, assignments, types, holidays, warnings };
  }

  /** Turno del grupo un día (O2): en «mismo turno para todos» vale para cada miembro sin nada propio ese día. */
  @Put('plan/:day')
  async setPlanDay(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('day', new ZodPipe(Day)) day: string,
    @Body(new ZodPipe(DayInput)) body: DayInput,
  ) {
    return this.setDay(groupId, 'group', day, body.shiftTypeIds);
  }

  @Post('placeholders')
  async createPlaceholder(@Param('groupId', ParseUUIDPipe) groupId: string, @Body(new ZodPipe(PlaceholderInput)) body: PlaceholderInput) {
    const group = await this.requireEditor(groupId);
    const [row] = await this.db.query<{ id: string; name: string; archived: boolean }>(
      `INSERT INTO roster_placeholders (organization_id, group_id, name) VALUES ($1, $2, $3)
       RETURNING id, name, false AS archived`, [group.organizationId, groupId, body.name]);
    return row;
  }

  @Patch('placeholders/:placeholderId')
  async updatePlaceholder(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('placeholderId', ParseUUIDPipe) placeholderId: string,
    @Body(new ZodPipe(PlaceholderUpdate)) body: PlaceholderUpdate,
  ) {
    await this.requireEditor(groupId);
    const [row] = await this.db.query<{ id: string; name: string; archived: boolean }>(
      `UPDATE roster_placeholders SET name = coalesce($3, name),
              archived_at = CASE WHEN $4 THEN coalesce(archived_at, now()) ELSE archived_at END
        WHERE id = $1 AND group_id = $2
        RETURNING id, name, archived_at IS NOT NULL AS archived`,
      [placeholderId, groupId, body.name ?? null, body.archived === true]);
    if (!row) throw new NotFoundException('Empleado ficticio no encontrado');
    // Retirado: sus días de hoy en adelante ya no valen; los pasados se quedan como historial.
    if (body.archived) {
      await this.db.query('DELETE FROM roster_assignments WHERE group_id = $1 AND placeholder_id = $2 AND day >= current_date',
        [groupId, placeholderId]);
    }
    return row;
  }

  /** Borrar del todo un empleado ficticio, con todos sus días, también los pasados. */
  @Delete('placeholders/:placeholderId')
  @HttpCode(204)
  async deletePlaceholder(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('placeholderId', ParseUUIDPipe) placeholderId: string,
  ) {
    await this.requireEditor(groupId);
    // Sus días se borran con él (ON DELETE CASCADE).
    const [row] = await this.db.query('DELETE FROM roster_placeholders WHERE id = $1 AND group_id = $2 RETURNING id', [placeholderId, groupId]);
    if (!row) throw new NotFoundException('Empleado ficticio no encontrado');
  }

  /** Un empleado real sustituye a un ficticio y hereda sus días desde la fecha indicada (O4). */
  @Post('placeholders/:placeholderId/replace')
  async replacePlaceholder(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('placeholderId', ParseUUIDPipe) placeholderId: string,
    @Body(new ZodPipe(ReplaceInput)) body: ReplaceInput,
  ) {
    await this.requireEditor(groupId);
    const [row] = await this.db.query<{ moved: number }>(
      `SELECT app.replace_placeholder(p.id, $3, $4::date) AS moved
         FROM roster_placeholders p WHERE p.id = $1 AND p.group_id = $2`, [placeholderId, groupId, body.userId, body.from]);
    if (!row) throw new NotFoundException('Empleado ficticio no encontrado');
    return { moved: row.moved };
  }

  @Put('placeholders/:placeholderId/:day')
  async setPlaceholderDay(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('placeholderId', ParseUUIDPipe) placeholderId: string,
    @Param('day', new ZodPipe(Day)) day: string,
    @Body(new ZodPipe(DayInput)) body: DayInput,
  ) {
    return this.setDay(groupId, { placeholderId }, day, body.shiftTypeIds);
  }

  /** Fija lo que tiene una persona un día: sustituye lo que hubiera. Lista vacía = Libre (C2). */
  @Put(':userId/:day')
  async setPersonDay(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Param('day', new ZodPipe(Day)) day: string,
    @Body(new ZodPipe(DayInput)) body: DayInput,
  ) {
    return this.setDay(groupId, { userId }, day, body.shiftTypeIds);
  }

  /**
   * Avisos de descansos y horas del periodo (B2). Se mira también el día de
   * antes y las semanas enteras, para que los avisos de los bordes salgan bien.
   * La fila del aviso va como en la app: «u:<id>», «p:<id>» o «plan».
   */
  private async warnings(groupId: string, settings: { minRestHours: number; maxWeekHours: number }, from: string, to: string): Promise<RestWarning[]> {
    const start = addDays(mondayOf(from), -1);
    const end = addDays(mondayOf(to), 7);
    const rows = await this.db.query<{ userId: string | null; placeholderId: string | null; day: string; shiftTypeId: string }>(
      `SELECT user_id AS "userId", placeholder_id AS "placeholderId", to_char(day, 'YYYY-MM-DD') AS day, shift_type_id AS "shiftTypeId"
         FROM app.group_roster($1, $2::date, $3::date)`, [groupId, start, end]);
    const types = await this.db.query<TimedType>(
      `SELECT id, kind, to_char(starts_at, 'HH24:MI') AS "startsAt", to_char(ends_at, 'HH24:MI') AS "endsAt",
              to_char(starts_at2, 'HH24:MI') AS "startsAt2", to_char(ends_at2, 'HH24:MI') AS "endsAt2"
         FROM shift_types WHERE group_id = $1`, [groupId]);
    const owned = rows.map((r) => ({ owner: r.userId ? `u:${r.userId}` : r.placeholderId ? `p:${r.placeholderId}` : 'plan', day: r.day, shiftTypeId: r.shiftTypeId }));
    return restWarnings(owned, new Map(types.map((t) => [t.id, t])), settings.minRestHours, settings.maxWeekHours)
      // Los de descanso, del periodo; los de la semana, de las semanas que se ven.
      .filter((w) => w.kind === 'rest' ? w.day >= from && w.day <= to : w.day <= to && addDays(w.day, 6) >= from);
  }

  private async requireEditor(groupId: string) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'calendar.edit', 'Solo un administrador cambia el cuadrante');
    return group;
  }

  /** Sustituye lo que tiene un día una persona, un ficticio o el grupo. */
  private async setDay(groupId: string, owner: Owner, day: string, shiftTypeIds: string[]): Promise<RosterAssignment[]> {
    const group = await this.requireEditor(groupId);
    const userId = owner !== 'group' && 'userId' in owner ? owner.userId : null;
    const placeholderId = owner !== 'group' && 'placeholderId' in owner ? owner.placeholderId : null;
    const sameOwner = 'user_id IS NOT DISTINCT FROM $2 AND placeholder_id IS NOT DISTINCT FROM $3';
    // Saldos (R4): si a una persona se le pone una ausencia, se anota si ese día le tocaba trabajar.
    // Normas de reparto (R9): también si ese día tenía noche.
    const [had] = userId
      ? await this.db.query<{ worked: boolean; night: boolean }>(
        'SELECT app.had_shift($1, $2, $3::date) AS worked, app.had_night($1, $2, $3::date) AS night', [groupId, userId, day])
      // Un ficticio: solo si tenía noche, para su histórico.
      : placeholderId
        ? await this.db.query<{ worked: boolean; night: boolean }>(
          'SELECT false AS worked, app.placeholder_had_night($1, $2, $3::date) AS night', [groupId, placeholderId, day])
        : [];
    const worked = had?.worked ?? false;
    const night = had?.night ?? false;
    // Todo en la misma transacción de la petición: si algo falla, el día queda como estaba.
    await this.db.query(`DELETE FROM roster_assignments WHERE group_id = $1 AND ${sameOwner} AND day = $4`,
      [groupId, userId, placeholderId, day]);
    for (const typeId of new Set(shiftTypeIds)) {
      await this.db.query(
        `INSERT INTO roster_assignments (organization_id, group_id, user_id, placeholder_id, day, shift_type_id, on_work_day, on_night)
         VALUES ($1, $2, $3, $4, $5, $6, $7 AND (SELECT kind = 'absence' FROM shift_types WHERE id = $6),
                 $8 AND (SELECT kind = 'absence' FROM shift_types WHERE id = $6))`,
        [group.organizationId, groupId, userId, placeholderId, day, typeId, worked, night]);
    }
    return this.db.query<RosterAssignment>(
      `SELECT user_id AS "userId", placeholder_id AS "placeholderId", to_char(day, 'YYYY-MM-DD') AS day,
              shift_type_id AS "shiftTypeId",
              CASE WHEN user_id IS NOT NULL THEN 'personal' WHEN placeholder_id IS NOT NULL THEN 'placeholder' ELSE 'plan' END AS source
         FROM roster_assignments WHERE group_id = $1 AND ${sameOwner} AND day = $4 ORDER BY kind DESC`,
      [groupId, userId, placeholderId, day]);
  }
}
