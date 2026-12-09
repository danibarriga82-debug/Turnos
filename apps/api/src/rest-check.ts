// Avisos de descansos y horas trabajadas (decisión B2). Solo cuentan los
// turnos con horas; las ausencias y los turnos sin horas no suman ni cortan
// el descanso.

/** Lo que hace falta de un tipo de turno: sus horas («HH:MM») y las del segundo tramo si es partido (C1). */
export interface TimedType {
  id: string;
  kind: 'shift' | 'absence';
  startsAt: string | null;
  endsAt: string | null;
  startsAt2: string | null;
  endsAt2: string | null;
}

/** Una asignación de una fila del cuadrante (persona, ficticio o turno del grupo). */
export interface OwnedAssignment { owner: string; day: string; shiftTypeId: string }

/**
 * Un aviso de una fila: 'rest' en el día cuyo turno empieza sin el descanso
 * mínimo (hours = horas de descanso que quedan; 0 o menos si se solapan), o
 * 'week' en el lunes de una semana que pasa del máximo (hours = horas de la semana).
 */
export interface RestWarning { owner: string; day: string; kind: 'rest' | 'week'; hours: number }

const MINUTES_PER_DAY = 1440;
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
const dayKey = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
/** Lunes de la semana de un día (la semana va de lunes a domingo). */
export const mondayOf = (day: string) => {
  const n = dayNumber(day);
  return dayKey(n - ((new Date(n * 86_400_000).getUTCDay() + 6) % 7));
};
export const addDays = (day: string, delta: number) => dayKey(dayNumber(day) + delta);

/** Tramos de un turno ese día, en minutos desde 1970; vacío si no tiene horas. */
function intervals(day: string, t: TimedType): { start: number; end: number }[] {
  if (t.kind !== 'shift' || !t.startsAt || !t.endsAt) return [];
  const base = dayNumber(day) * MINUTES_PER_DAY;
  const tramo = (from: string, to: string, offset: number) => {
    const start = base + offset + minutesOf(from);
    const length = (minutesOf(to) - minutesOf(from) + MINUTES_PER_DAY) % MINUTES_PER_DAY || MINUTES_PER_DAY;
    return { start, end: start + length };
  };
  const first = tramo(t.startsAt, t.endsAt, 0);
  if (!t.startsAt2 || !t.endsAt2) return [first];
  // El segundo tramo empieza después del primero: si su hora es menor, es del día siguiente.
  const offset = minutesOf(t.startsAt2) < minutesOf(t.startsAt) ? MINUTES_PER_DAY : 0;
  return [first, tramo(t.startsAt2, t.endsAt2, offset)];
}

/**
 * Avisos de cada fila. Las asignaciones deben cubrir algo más que el periodo
 * que se muestra (el día anterior y las semanas enteras) para que los avisos
 * de los bordes salgan bien; el que llama se queda con los del periodo.
 */
export function restWarnings(
  assignments: OwnedAssignment[], types: Map<string, TimedType>, minRestHours: number, maxWeekHours: number,
): RestWarning[] {
  const shifts = new Map<string, { day: string; start: number; end: number; minutes: number }[]>();
  for (const a of assignments) {
    const type = types.get(a.shiftTypeId);
    const parts = type ? intervals(a.day, type) : [];
    if (parts.length === 0) continue;
    const shift = {
      day: a.day, start: parts[0]!.start, end: parts[parts.length - 1]!.end,
      minutes: parts.reduce((sum, p) => sum + p.end - p.start, 0),
    };
    shifts.set(a.owner, [...(shifts.get(a.owner) ?? []), shift]);
  }

  const warnings: RestWarning[] = [];
  for (const [owner, list] of shifts) {
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i++) {
      const rest = (list[i]!.start - list[i - 1]!.end) / 60;
      if (rest < minRestHours) warnings.push({ owner, day: list[i]!.day, kind: 'rest', hours: Math.round(rest * 10) / 10 });
    }
    // Cada turno cuenta entero en la semana del día en que empieza.
    const weeks = new Map<string, number>();
    for (const s of list) weeks.set(mondayOf(s.day), (weeks.get(mondayOf(s.day)) ?? 0) + s.minutes);
    for (const [monday, minutes] of weeks) {
      if (minutes / 60 > maxWeekHours) warnings.push({ owner, day: monday, kind: 'week', hours: Math.round(minutes / 6) / 10 });
    }
  }
  return warnings.sort((a, b) => a.day.localeCompare(b.day) || a.owner.localeCompare(b.owner));
}
