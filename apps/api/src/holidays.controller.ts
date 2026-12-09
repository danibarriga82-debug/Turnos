import { Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { AccessService, type GroupContext } from './access.js';
import { DbService } from './db/db.service.js';
import { HOLIDAY_YEARS, officialHolidays, type Holiday } from './holidays-es.js';
import { ZodPipe } from './validation.js';

const Day = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, 'día en formato AAAA-MM-DD');
const LocalInput = z.object({ day: Day, name: z.string().trim().min(1).max(60) });
type LocalInput = z.infer<typeof LocalInput>;
const YearQuery = z.object({ year: z.coerce.number().int().min(2000).max(2100) });
type YearQuery = z.infer<typeof YearQuery>;

/**
 * Festivos de un grupo entre dos días: los del BOE de su comunidad (o los de
 * toda España si no la ha elegido) y los locales que ha añadido el
 * administrador. Vacío si el grupo no marca los festivos (H1).
 */
export async function groupHolidays(db: DbService, group: GroupContext, from: string, to: string): Promise<Holiday[]> {
  if (!group.roster.holidaysVisible) return [];
  const local = await db.query<Holiday>(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day, name, 'local' AS scope FROM group_holidays
      WHERE group_id = $1 AND day BETWEEN $2::date AND $3::date`, [group.id, from, to]);
  return [...officialHolidays(group.roster.holidayRegion, from, to), ...local]
    .sort((a, b) => a.day.localeCompare(b.day));
}

/** Festivos del grupo (F3, H1): los locales los añade y quita su administrador. */
@Controller('groups/:groupId/holidays')
export class HolidaysController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  /** Los festivos de un año, también con el ajuste apagado (para configurarlo), y si hay datos del BOE de ese año. */
  @Get()
  async list(@Param('groupId', ParseUUIDPipe) groupId: string, @Query(new ZodPipe(YearQuery)) { year }: YearQuery) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'group.configure', 'Solo un administrador configura los festivos');
    const from = `${year}-01-01`;
    const to = `${year}-12-31`;
    const local = await this.db.query<Holiday & { id: string }>(
      `SELECT id, to_char(day, 'YYYY-MM-DD') AS day, name, 'local' AS scope FROM group_holidays
        WHERE group_id = $1 AND day BETWEEN $2::date AND $3::date ORDER BY day`, [groupId, from, to]);
    return { year, official: officialHolidays(group.roster.holidayRegion, from, to), local, hasOfficialData: HOLIDAY_YEARS.includes(year) };
  }

  @Post()
  async add(@Param('groupId', ParseUUIDPipe) groupId: string, @Body(new ZodPipe(LocalInput)) body: LocalInput) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'group.configure', 'Solo un administrador configura los festivos');
    const [row] = await this.db.query<Holiday & { id: string }>(
      `INSERT INTO group_holidays (organization_id, group_id, day, name) VALUES ($1, $2, $3::date, $4)
       RETURNING id, to_char(day, 'YYYY-MM-DD') AS day, name, 'local' AS scope`,
      [group.organizationId, groupId, body.day, body.name]);
    return row;
  }

  @Delete(':holidayId')
  async remove(@Param('groupId', ParseUUIDPipe) groupId: string, @Param('holidayId', ParseUUIDPipe) holidayId: string) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'group.configure', 'Solo un administrador configura los festivos');
    const rows = await this.db.query(`DELETE FROM group_holidays WHERE id = $1 AND group_id = $2 RETURNING id`, [holidayId, groupId]);
    if (rows.length === 0) throw new NotFoundException('Festivo no encontrado');
    return { deleted: true };
  }
}
