import type { Holiday } from './api';
import { MONTHS } from './calendar';

/** Comunidades y ciudades autónomas, con el código que usa la API (igual que apps/api/src/holidays-es.ts). */
export const REGIONS: { code: string; name: string }[] = [
  { code: 'AN', name: 'Andalucía' }, { code: 'AR', name: 'Aragón' }, { code: 'AS', name: 'Asturias' },
  { code: 'IB', name: 'Illes Balears' }, { code: 'CN', name: 'Canarias' }, { code: 'CB', name: 'Cantabria' },
  { code: 'CL', name: 'Castilla y León' }, { code: 'CM', name: 'Castilla-La Mancha' }, { code: 'CT', name: 'Cataluña' },
  { code: 'VC', name: 'Comunitat Valenciana' }, { code: 'EX', name: 'Extremadura' }, { code: 'GA', name: 'Galicia' },
  { code: 'MD', name: 'Comunidad de Madrid' }, { code: 'MC', name: 'Región de Murcia' }, { code: 'NC', name: 'Comunidad Foral de Navarra' },
  { code: 'PV', name: 'País Vasco' }, { code: 'RI', name: 'La Rioja' }, { code: 'CE', name: 'Ceuta' }, { code: 'ML', name: 'Melilla' },
];

export const regionName = (code: string | null) => REGIONS.find((r) => r.code === code)?.name ?? null;

/** Rojo de los festivos, como en un calendario de papel. */
export const HOLIDAY_RED = '#d32f2f';

/** «12 de octubre» */
export function holidayDate(h: Holiday): string {
  const [, m, d] = h.day.split('-').map(Number);
  return `${d} de ${MONTHS[m! - 1]}`;
}

export const SCOPE_LABEL: Record<Holiday['scope'], string> = { national: 'Toda España', regional: 'Comunidad', local: 'Local' };
