import { Controller, Get, Header, HttpCode, Inject, NotFoundException, Param, Post } from '@nestjs/common';
import pg from 'pg';
import { Public } from './auth/auth.guard.js';
import { APP_POOL, DbService } from './db/db.service.js';

/** Hora de los turnos: la de España peninsular. */
const TIME_ZONE = 'Europe/Madrid';

/** «2027-03-05» y «07:00», en hora de Madrid → «20270305T060000Z». */
export function madridToUtc(day: string, time: string, plusDays = 0): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  const guess = Date.UTC(y, m - 1, d + plusDays, hh, mm);
  // Diferencia entre la hora de Madrid y la UTC en ese momento (cambia en verano).
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(guess)).map((p) => [p.type, p.value]));
  const asMadrid = Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!);
  return stamp(new Date(guess - (asMadrid - guess)));
}

function stamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

const dateOnly = (day: string, plusDays = 0) => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + plusDays)).toISOString().slice(0, 10).replace(/-/g, '');
};

/** Texto de iCalendar: se escapan comas, puntos y coma, barras y saltos de línea. */
const text = (value: string) => value.replace(/[\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');

/** Las líneas de más de 75 caracteres se parten (RFC 5545). */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    out.push(rest.slice(0, 74));
    rest = ` ${rest.slice(74)}`;
  }
  out.push(rest);
  return out.join('\r\n');
}

type Type = { id: string; kind: 'shift' | 'absence'; name: string; startsAt: string | null; endsAt: string | null;
  startsAt2: string | null; endsAt2: string | null; systemKey: string | null };
export type FeedDay = { groupId: string; groupName: string; day: string; type: Type };

/** El calendario (iCalendar) con los turnos y ausencias de la persona. */
export function icsOf(days: FeedDay[], now = new Date()): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Turnia//Cuadrante//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:Mis turnos', `X-WR-TIMEZONE:${TIME_ZONE}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  const created = stamp(now);
  for (const { groupId, groupName, day, type } of days) {
    const parts: [string, string][] = type.kind === 'shift' && type.startsAt && type.endsAt
      ? [[type.startsAt, type.endsAt], ...(type.startsAt2 && type.endsAt2 ? [[type.startsAt2, type.endsAt2] as [string, string]] : [])]
      : [];
    const base = [`SUMMARY:${text(`${type.name} · ${groupName}`)}`, 'TRANSP:' + (type.kind === 'shift' ? 'OPAQUE' : 'TRANSPARENT')];
    if (parts.length === 0) {
      // Sin horas (una ausencia, o un turno sin horario): todo el día.
      lines.push('BEGIN:VEVENT', `UID:${groupId}-${day}-${type.id}@turnos`, `DTSTAMP:${created}`,
        `DTSTART;VALUE=DATE:${dateOnly(day)}`, `DTEND;VALUE=DATE:${dateOnly(day, 1)}`, ...base, 'END:VEVENT');
      continue;
    }
    parts.forEach(([start, end], i) => {
      // Acaba al día siguiente si la hora de fin no es posterior a la de inicio (noches).
      const nextDay = end <= start ? 1 : 0;
      lines.push('BEGIN:VEVENT', `UID:${groupId}-${day}-${type.id}-${i}@turnos`, `DTSTAMP:${created}`,
        `DTSTART:${madridToUtc(day, start)}`, `DTEND:${madridToUtc(day, end, nextDay)}`, ...base, 'END:VEVENT');
    });
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/**
 * Turnos en el calendario del móvil (U6). El enlace de cada persona se pide
 * con la sesión; el calendario lo abre sin sesión, con el enlace secreto.
 */
@Controller()
export class CalendarController {
  constructor(private readonly db: DbService, @Inject(APP_POOL) private readonly pool: pg.Pool) {}

  /** El enlace de calendario de la persona (se crea la primera vez). */
  @Get('me/calendar-feed')
  async token() {
    const [row] = await this.db.query<{ token: string }>('SELECT app.calendar_feed_token(false) AS token');
    return { token: row!.token };
  }

  /** Un enlace nuevo: el anterior deja de valer. */
  @Post('me/calendar-feed/reset')
  @HttpCode(200)
  async reset() {
    const [row] = await this.db.query<{ token: string }>('SELECT app.calendar_feed_token(true) AS token');
    return { token: row!.token };
  }

  /** El calendario: del mes pasado a un año vista, de todos los grupos en los que trabaja. */
  @Public()
  @Get('calendar/:file')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Cache-Control', 'private, max-age=900')
  async feed(@Param('file') file: string) {
    const token = /^([a-f0-9]{64})\.ics$/.exec(file)?.[1];
    const { rows } = token ? await this.pool.query<{ user: string | null }>('SELECT app.calendar_feed_user($1) AS user', [token]) : { rows: [] };
    const userId = rows[0]?.user;
    if (!userId) throw new NotFoundException('Calendario no encontrado');
    const from = new Date(Date.now() - 31 * 86_400_000).toISOString().slice(0, 10);
    const to = new Date(Date.now() + 366 * 86_400_000).toISOString().slice(0, 10);
    const days = await this.db.asUser(userId, async () => {
      const groups = await this.db.query<{ id: string; name: string }>(
        `SELECT g.id, g.name FROM group_memberships m JOIN groups g ON g.id = m.group_id
          WHERE m.user_id = $1 AND m.left_at IS NULL AND m.works ORDER BY lower(g.name)`, [userId]);
      const result: FeedDay[] = [];
      for (const g of groups) {
        const types = new Map((await this.db.query<Type>(
          `SELECT id, kind, name, to_char(starts_at, 'HH24:MI') AS "startsAt", to_char(ends_at, 'HH24:MI') AS "endsAt",
                  to_char(starts_at2, 'HH24:MI') AS "startsAt2", to_char(ends_at2, 'HH24:MI') AS "endsAt2", system_key AS "systemKey"
             FROM shift_types WHERE group_id = $1`, [g.id])).map((t) => [t.id, t]));
        const mine = await this.db.query<{ day: string; shiftTypeId: string }>(
          `SELECT to_char(day, 'YYYY-MM-DD') AS day, shift_type_id AS "shiftTypeId"
             FROM app.group_roster($1, $2::date, $3::date) WHERE user_id = $4 ORDER BY day`, [g.id, from, to, userId]);
        for (const a of mine) {
          const type = types.get(a.shiftTypeId);
          // «Libre» y el saliente de noche no se apuntan: son días sin trabajo.
          if (!type || type.systemKey === 'free' || type.systemKey === 'post_night') continue;
          result.push({ groupId: g.id, groupName: g.name, day: a.day, type });
        }
      }
      return result;
    });
    return icsOf(days);
  }
}
