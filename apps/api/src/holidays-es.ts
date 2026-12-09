// Festivos nacionales y autonómicos de España (F3, decisión H1), copiados de
// la relación anual de fiestas laborales que publica el BOE. Cada año hay que
// añadir el siguiente (sale en octubre): generar las filas desde la tabla del
// BOE, sin pasarlas a mano.
//
// Cada fila: [día, nombre, comunidades]. «*» = toda España.
// No incluyen los festivos insulares de Canarias ni el cambio del Valle de
// Arán: van como festivos locales del grupo, igual que los de cada municipio.

/** Comunidades autónomas y ciudades autónomas, con el código que usa la app. */
export const REGIONS = {
  AN: 'Andalucía', AR: 'Aragón', AS: 'Asturias', IB: 'Illes Balears', CN: 'Canarias', CB: 'Cantabria',
  CL: 'Castilla y León', CM: 'Castilla-La Mancha', CT: 'Cataluña', VC: 'Comunitat Valenciana', EX: 'Extremadura',
  GA: 'Galicia', MD: 'Comunidad de Madrid', MC: 'Región de Murcia', NC: 'Comunidad Foral de Navarra',
  PV: 'País Vasco', RI: 'La Rioja', CE: 'Ceuta', ML: 'Melilla',
} as const;
export type Region = keyof typeof REGIONS;

type Row = readonly [day: string, name: string, regions: string];

/** BOE-A-2025-21667 (fiestas laborales de 2026). */
const ES_2026: Row[] = [
  ["2026-01-01","Año Nuevo","*"],
  ["2026-01-06","Epifanía del Señor","*"],
  ["2026-02-28","Día de Andalucía","AN"],
  ["2026-03-02","Lunes siguiente al Día de les Illes Balears","IB"],
  ["2026-03-19","San José","GA MC NC PV VC"],
  ["2026-03-20","Fiesta del Eid Fitr","ML"],
  ["2026-04-02","Jueves Santo","AN AR AS IB CN CB CM CL EX GA MD MC NC PV RI CE ML"],
  ["2026-04-03","Viernes Santo","*"],
  ["2026-04-06","Lunes de Pascua","IB CM CT NC PV RI VC"],
  ["2026-04-23","San Jorge/Día de Aragón","AR"],
  ["2026-04-23","Fiesta de Castilla y León","CL"],
  ["2026-05-01","Fiesta del Trabajo","*"],
  ["2026-05-02","Fiesta de la Comunidad de Madrid","MD"],
  ["2026-05-27","Fiesta Sacrificio-Eidul Adha","CE"],
  ["2026-05-27","Fiesta Sacrificio-Aid al Adha","ML"],
  ["2026-05-30","Día de Canarias","CN"],
  ["2026-06-04","Corpus Christi","CM"],
  ["2026-06-09","Día de la Región de Murcia","MC"],
  ["2026-06-09","Día de la Rioja","RI"],
  ["2026-06-24","San Juan","CT GA VC"],
  ["2026-07-25","Santiago Apóstol/Día Nacional de Galicia","GA PV"],
  ["2026-07-28","Día de las Instituciones de Cantabria","CB"],
  ["2026-08-05","Nuestra Señora de África","CE"],
  ["2026-08-15","Asunción de la Virgen","*"],
  ["2026-09-02","Día de Ceuta","CE"],
  ["2026-09-08","Día de Asturias","AS"],
  ["2026-09-08","Día de Extremadura","EX"],
  ["2026-09-11","Fiesta Nacional de Cataluña","CT"],
  ["2026-09-15","La Bien Aparecida","CB"],
  ["2026-10-09","Día de la Comunitat Valenciana","VC"],
  ["2026-10-12","Fiesta Nacional de España","*"],
  ["2026-11-02","Día siguiente a Todos los Santos","AN AR AS CN CM CL EX MD NC"],
  ["2026-12-07","Lunes siguiente al Día de la Constitución Española","AN AR AS CB CL EX MD MC RI ML"],
  ["2026-12-08","Inmaculada Concepción","*"],
  ["2026-12-25","Natividad del Señor","*"],
  ["2026-12-26","San Esteban","IB CT"],
];

/** BOE-A-2026-21254 (fiestas laborales de 2027). */
const ES_2027: Row[] = [
  ["2027-01-01","Año Nuevo","*"],
  ["2027-01-06","Epifanía del Señor","*"],
  ["2027-03-01","Día de Andalucía","AN"],
  ["2027-03-01","Día de les Illes Balears","IB"],
  ["2027-03-10","Fiesta del Eid Fitr","ML"],
  ["2027-03-19","San José","GA MD MC NC VC"],
  ["2027-03-25","Jueves Santo","AN AR AS IB CN CB CM CL EX GA MD MC NC PV RI CE ML"],
  ["2027-03-26","Viernes Santo","*"],
  ["2027-03-29","Lunes de Pascua","IB CT NC PV RI VC"],
  ["2027-04-23","San Jorge/Día de Aragón","AR"],
  ["2027-04-23","Fiesta de Castilla y León","CL"],
  ["2027-05-01","Fiesta del Trabajo","*"],
  ["2027-05-17","Día de las Letras Gallegas","GA"],
  ["2027-05-17","Eidul Adha-Fiesta Sacrificio","CE"],
  ["2027-05-17","Fiesta Sacrificio-Aid Al Adha","ML"],
  ["2027-05-27","Corpus Christi","CM"],
  ["2027-05-31","Día de Castilla-La Mancha","CM"],
  ["2027-06-09","Día de la Región de Murcia","MC"],
  ["2027-06-09","Día de La Rioja","RI"],
  ["2027-06-24","Día de San Juan","CT"],
  ["2027-07-28","Día de las Instituciones de Cantabria","CB"],
  ["2027-08-05","Nuestra Señora de África","CE"],
  ["2027-08-16","Lunes siguiente a asunción de la Virgen","AN AR AS CN CL MD"],
  ["2027-09-08","Día de Asturias","AS"],
  ["2027-09-08","Día de Extremadura","EX"],
  ["2027-09-11","Fiesta Nacional de Cataluña","CT"],
  ["2027-09-15","La Bien Aparecida","CB"],
  ["2027-10-07","Aniversario 1er Gobierno Euskadi","PV"],
  ["2027-10-09","Día de la Comunitat Valenciana","VC"],
  ["2027-10-11","Sustitución 15 de agosto","EX"],
  ["2027-10-12","Fiesta Nacional de España","*"],
  ["2027-11-01","Todos los Santos","*"],
  ["2027-12-06","Día de la Constitución Española","*"],
  ["2027-12-08","Inmaculada Concepción","*"],
  ["2027-12-25","Natividad del Señor","*"],
];

const ROWS: Row[] = [...ES_2026, ...ES_2027];
/** Años de los que hay datos del BOE. */
export const HOLIDAY_YEARS = [2026, 2027];

export interface Holiday { day: string; name: string; scope: 'national' | 'regional' | 'local' }

/**
 * Festivos nacionales y autonómicos entre dos días (incluidos). Con comunidad,
 * los suyos; sin comunidad, solo los de toda España.
 */
export function officialHolidays(region: Region | null, from: string, to: string): Holiday[] {
  return ROWS
    .filter(([day, , regions]) => day >= from && day <= to
      && (regions === '*' || (region !== null && regions.split(' ').includes(region))))
    .map(([day, name, regions]) => ({ day, name, scope: regions === '*' ? 'national' : 'regional' }));
}
