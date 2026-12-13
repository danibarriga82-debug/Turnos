import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { z } from 'zod';
import { AccessService, type GroupContext } from './access.js';
import { dayKind, weekendCheck, type DayKind } from './allocation.js';
import { DbService } from './db/db.service.js';
import { ZodPipe } from './validation.js';

const YearQuery = z.object({ year: z.coerce.number().int().min(2000).max(2100) });
type YearQuery = z.infer<typeof YearQuery>;

export type DayOff = { day: string; shiftTypeId: string; onNight: boolean; counts: boolean };

/**
 * Histórico en un año: cuántos días ha librado de cada tipo (noches, noches de
 * fin de semana, fines de semana y festivos, otros), con la misma cuenta que
 * el reparto (R9), y cuántos días de cada permiso.
 */
export async function summarize(db: DbService, group: GroupContext, year: number, name: string, days: DayOff[]) {
  const isWeekend = await weekendCheck(db, group, `${year}-01-01`, `${year}-12-31`);
  const kinds: Record<DayKind, number> = { night: 0, weekend_night: 0, weekend: 0, other: 0 };
  const perType = new Map<string, number>();
  for (const d of days) {
    perType.set(d.shiftTypeId, (perType.get(d.shiftTypeId) ?? 0) + 1);
    // Como en el reparto: ni «Libre», ni el saliente de noche, ni la salud cuentan como días librados.
    if (d.counts) kinds[dayKind(isWeekend(d.day), d.onNight)] += 1;
  }
  // Los permisos del grupo (no «Libre» ni el saliente); los retirados, solo si tienen días ese año.
  const types = await db.query<{ id: string; archived: boolean }>(
    `SELECT id, archived_at IS NOT NULL AS archived FROM shift_types
      WHERE group_id = $1 AND kind = 'absence' AND system_key IS DISTINCT FROM 'free' AND system_key IS DISTINCT FROM 'post_night'
      ORDER BY sort_order, lower(name)`, [group.id]);
  return {
    year,
    name,
    daysOff: { night: kinds.night, weekendNight: kinds.weekend_night, weekend: kinds.weekend, other: kinds.other },
    permissions: types
      .filter((t) => !t.archived || perType.has(t.id))
      .map((t) => ({ shiftTypeId: t.id, days: perType.get(t.id) ?? 0 })),
  };
}

export const DAYS = `SELECT to_char(day, 'YYYY-MM-DD') AS day, shift_type_id AS "shiftTypeId", on_night AS "onNight", counts`;

/** Histórico de una persona: lo ve ella y quien administra el grupo. */
@Controller('groups/:groupId/members/:userId/summary')
export class MemberSummaryController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  @Get()
  async get(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query(new ZodPipe(YearQuery)) { year }: YearQuery,
  ) {
    const group = await this.access.group(groupId);
    const days = await this.db.query<DayOff>(
      `${DAYS} FROM app.member_days_off($1, $2, $3::date, $4::date) ORDER BY day`, [groupId, userId, `${year}-01-01`, `${year}-12-31`]);
    const [person] = await this.db.query<{ name: string }>('SELECT display_name AS name FROM users WHERE id = $1', [userId]);
    return summarize(this.db, group, year, person?.name ?? '', days);
  }
}

/** Histórico de un empleado ficticio: solo para quien administra el grupo. */
@Controller('groups/:groupId/placeholders/:placeholderId/summary')
export class PlaceholderSummaryController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  @Get()
  async get(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('placeholderId', ParseUUIDPipe) placeholderId: string,
    @Query(new ZodPipe(YearQuery)) { year }: YearQuery,
  ) {
    const group = await this.access.group(groupId);
    const days = await this.db.query<DayOff>(
      `${DAYS} FROM app.placeholder_days_off($1, $2, $3::date, $4::date) ORDER BY day`, [groupId, placeholderId, `${year}-01-01`, `${year}-12-31`]);
    const [placeholder] = await this.db.query<{ name: string }>('SELECT name FROM roster_placeholders WHERE id = $1', [placeholderId]);
    return summarize(this.db, group, year, placeholder?.name ?? '', days);
  }
}
