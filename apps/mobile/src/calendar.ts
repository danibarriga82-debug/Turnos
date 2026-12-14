// Fechas del cuadrante, en formato español (decisión F3). Los meses se
// manejan como «AAAA-MM» y los días como «AAAA-MM-DD», igual que la API.

export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** Días de la semana empezando en lunes, como en España. */
export const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const DAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** Vistas del cuadrante (decisión V1). */
export type PeriodMode = 'week' | 'month' | 'year';

const pad = (n: number) => String(n).padStart(2, '0');

/** Fecha local (a mediodía, para que los cambios de hora no muevan el día). */
function parse(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y!, m! - 1, d!, 12);
}
function keyOf(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayKey(): string {
  return keyOf(new Date());
}

export function addDays(day: string, delta: number): string {
  const d = parse(day);
  d.setDate(d.getDate() + delta);
  return keyOf(d);
}

/** Día de la semana: 0 = lunes … 6 = domingo. */
export function weekdayOf(day: string): number {
  return (parse(day).getDay() + 6) % 7;
}

/** El lunes de esa semana o, si ya ha pasado, el siguiente: el mismo día si es lunes. */
export function nextMonday(day: string): string {
  const w = weekdayOf(day);
  return w === 0 ? day : addDays(day, 7 - w);
}

export interface CalendarDay {
  key: string;      // AAAA-MM-DD
  month: string;    // AAAA-MM
  number: number;   // 1..31
  weekday: number;  // 0 = lunes ... 6 = domingo
}

/** Todos los días entre dos fechas, ambas incluidas. */
export function daysBetween(from: string, to: string): CalendarDay[] {
  const days: CalendarDay[] = [];
  for (let key = from; key <= to; key = addDays(key, 1)) {
    const d = parse(key);
    days.push({ key, month: key.slice(0, 7), number: d.getDate(), weekday: (d.getDay() + 6) % 7 });
  }
  return days;
}

/** «marzo de 2027» */
export function monthTitle(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[m! - 1]} de ${y}`;
}

/** «lunes 1 de marzo» */
export function dayTitle(day: string): string {
  const d = parse(day);
  return `${DAY_NAMES[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
}

export interface Period { from: string; to: string; title: string }

/** El periodo (semana de lunes a domingo, mes o año) que contiene el día `anchor`. */
export function periodOf(mode: PeriodMode, anchor: string): Period {
  const d = parse(anchor);
  if (mode === 'year') {
    const y = d.getFullYear();
    return { from: `${y}-01-01`, to: `${y}-12-31`, title: String(y) };
  }
  if (mode === 'month') {
    const month = anchor.slice(0, 7);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    return { from: `${month}-01`, to: `${month}-${pad(last)}`, title: monthTitle(month) };
  }
  const from = addDays(anchor, -((d.getDay() + 6) % 7));
  const to = addDays(from, 6);
  const [a, b] = [parse(from), parse(to)];
  const title = a.getFullYear() !== b.getFullYear()
    ? `${a.getDate()} de ${MONTHS[a.getMonth()]} de ${a.getFullYear()} – ${b.getDate()} de ${MONTHS[b.getMonth()]} de ${b.getFullYear()}`
    : a.getMonth() !== b.getMonth()
      ? `${a.getDate()} de ${MONTHS[a.getMonth()]} – ${b.getDate()} de ${MONTHS[b.getMonth()]} de ${b.getFullYear()}`
      : `${a.getDate()} – ${b.getDate()} de ${MONTHS[b.getMonth()]} de ${b.getFullYear()}`;
  return { from, to, title };
}

/** Mueve el día de referencia una semana, un mes o un año adelante (+1) o atrás (-1). */
export function movePeriod(mode: PeriodMode, anchor: string, delta: number): string {
  if (mode === 'week') return addDays(anchor, 7 * delta);
  const d = parse(anchor);
  // Al día 1, para que pasar de un 31 a un mes corto no salte dos meses.
  return keyOf(mode === 'month'
    ? new Date(d.getFullYear(), d.getMonth() + delta, 1, 12)
    : new Date(d.getFullYear() + delta, d.getMonth(), 1, 12));
}

/** «2027-03-01» → «01/03/2027» */
export function toSpanishDate(day: string): string {
  const [y, m, d] = day.split('-');
  return `${d}/${m}/${y}`;
}

/** «1/3/2027» o «01/03/2027» → «2027-03-01»; null si no es una fecha válida. */
export function fromSpanishDate(text: string): string | null {
  const parts = text.trim().split('/');
  if (parts.length !== 3) return null;
  const [d, m, y] = parts.map(Number);
  if (!d || !m || !y || y < 2000 || y > 2100) return null;
  const date = new Date(y, m - 1, d, 12);
  if (date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return keyOf(date);
}

/**
 * Primera letra en mayúscula: «diciembre de 2026» → «Diciembre de 2026».
 * (El estilo textTransform: 'capitalize' pone mayúscula a cada palabra.)
 */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
