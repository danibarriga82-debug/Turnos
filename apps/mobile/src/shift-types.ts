import type { ShiftType } from './api';

/**
 * Colores para elegir al crear o editar un turno o ausencia: 24 tonos bien
 * distintos entre sí, ordenados como un arcoíris (incluye los de los tipos iniciales).
 */
export const SHIFT_COLORS = [
  '#e53935', '#e57373', '#f06292', '#ad1457', // rojo, salmón, rosa, frambuesa
  '#7b1fa2', '#ba68c8', '#5e35b1', '#283593', // morado, lila, violeta, azul marino
  '#1e88e5', '#4fc3f7', '#00897b', '#4db6ac', // azul, celeste, verde azulado, aguamarina
  '#43a047', '#7cb342', '#c0ca33', '#fdd835', // verde, verde claro, lima, amarillo
  '#f9a825', '#fb8c00', '#f4511e', '#6d4c41', // mostaza, naranja, teja, marrón
  '#a1887f', '#9e9e9e', '#546e7a', '#212121', // arena, gris, gris azulado, negro
];

/**
 * Horario de un turno para mostrarlo: «07:00 – 15:00», «22:00 – 07:00 (acaba al día siguiente)»,
 * «08:00 – 12:00 y 16:00 – 20:00» (partido) o «Sin horario».
 */
export function hoursLabel(type: Pick<ShiftType, 'startsAt' | 'endsAt'> & Partial<Pick<ShiftType, 'startsAt2' | 'endsAt2'>>): string {
  if (!type.startsAt || !type.endsAt) return 'Sin horario';
  const second = type.startsAt2 && type.endsAt2 ? ` y ${type.startsAt2} – ${type.endsAt2}` : '';
  const last = second ? { from: type.startsAt, to: type.endsAt2! } : { from: type.startsAt, to: type.endsAt };
  const nextDay = last.to <= last.from;
  return `${type.startsAt} – ${type.endsAt}${second}${nextDay ? ' (acaba al día siguiente)' : ''}`;
}

/**
 * Abreviatura de un tipo en las casillas: la que manda la API, que no se
 * repite dentro del grupo (V3); si no llega, la de dos letras.
 */
export function abbrOf(type: Pick<ShiftType, 'name'> & { abbr?: string }): string {
  return type.abbr || shortLabel(type.name);
}

/** Abreviatura de dos letras: «Ma» (Mañana), «AP» (Asuntos propios). */
export function shortLabel(name: string): string {
  const words = name.trim().split(' ').filter(Boolean);
  if (words.length >= 2) return (words[0]![0]! + words[1]![0]!).toUpperCase();
  const word = words[0] ?? '?';
  return word.charAt(0).toUpperCase() + word.charAt(1).toLowerCase();
}

/** Texto blanco o negro, el que mejor se lea sobre ese color de fondo. */
export function textColorOn(hex: string): '#000' | '#fff' {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
  return luminance > 0.4 ? '#000' : '#fff';
}

/** «7:00» o «0700» → «07:00»; null si no es una hora válida. */
export function normalizeTime(text: string): string | null {
  const digits = text.replace(/[^0-9]/g, '');
  if (digits.length < 3 || digits.length > 4) return null;
  const hours = Number(digits.slice(0, digits.length - 2));
  const minutes = Number(digits.slice(-2));
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
