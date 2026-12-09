import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mondayOf, restWarnings, type TimedType } from '../src/rest-check.js';

const type = (id: string, startsAt: string | null, endsAt: string | null, second?: [string, string]): TimedType =>
  ({ id, kind: 'shift', startsAt, endsAt, startsAt2: second?.[0] ?? null, endsAt2: second?.[1] ?? null });
const types = new Map([
  ['M', type('M', '07:00', '15:00')],
  ['T', type('T', '15:00', '23:00')],
  ['N', type('N', '22:00', '07:00')],
  ['P', type('P', '08:00', '12:00', ['15:00', '19:00'])],
  ['S', type('S', null, null)],
  ['V', { ...type('V', null, null), kind: 'absence' as const }],
]);
const run = (days: [string, string][], minRest = 12, maxWeek = 40) =>
  restWarnings(days.map(([day, id]) => ({ owner: 'u:1', day, shiftTypeId: id })), types, minRest, maxWeek)
    .map((w) => `${w.kind} ${w.day} ${w.hours}`);

test('la semana va de lunes a domingo', () => {
  assert.equal(mondayOf('2027-03-01'), '2027-03-01'); // lunes
  assert.equal(mondayOf('2027-03-07'), '2027-03-01'); // domingo
  assert.equal(mondayOf('2027-03-08'), '2027-03-08');
});

test('noche y luego mañana: 0 h de descanso; tarde y luego mañana: 8 h (B2)', () => {
  assert.deepEqual(run([['2027-03-01', 'N'], ['2027-03-02', 'M']]), ['rest 2027-03-02 0']);
  assert.deepEqual(run([['2027-03-01', 'T'], ['2027-03-02', 'M']]), ['rest 2027-03-02 8']);
  assert.deepEqual(run([['2027-03-01', 'M'], ['2027-03-02', 'M']]), [], '16 h de descanso');
  assert.deepEqual(run([['2027-03-01', 'T'], ['2027-03-02', 'M']], 8), [], 'con un mínimo de 8 h vale');
});

test('el horario partido cuenta sus dos tramos y no se avisa del descanso de en medio (C1)', () => {
  assert.deepEqual(run([['2027-03-01', 'P'], ['2027-03-02', 'M']]), [], 'de 19:00 a 07:00 son 12 h');
  assert.deepEqual(run([['2027-03-01', 'P'], ['2027-03-02', 'M']], 13), ['rest 2027-03-02 12']);
});

test('más de 40 h en una semana: aviso en el lunes con las horas', () => {
  const week = ['01', '02', '03', '04', '05', '06'].map((d) => [`2027-03-${d}`, 'M'] as [string, string]);
  assert.deepEqual(run(week), ['week 2027-03-01 48']);
  assert.deepEqual(run(week.slice(0, 5)), [], '40 h justas');
  // La noche del domingo cuenta en su semana aunque acabe el lunes.
  assert.deepEqual(run([...week.slice(0, 5), ['2027-03-07', 'N']]), ['week 2027-03-01 49']);
});

test('las ausencias y los turnos sin horas no cuentan ni cortan el descanso', () => {
  assert.deepEqual(run([['2027-03-01', 'N'], ['2027-03-02', 'S'], ['2027-03-02', 'V']]), []);
  assert.deepEqual(run([['2027-03-01', 'T'], ['2027-03-02', 'V'], ['2027-03-03', 'M']]), []);
});
