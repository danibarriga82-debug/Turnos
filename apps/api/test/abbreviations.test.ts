import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abbreviations } from '../src/abbreviations.js';

const abbr = (...names: string[]) => {
  const map = abbreviations(names.map((name, i) => ({ id: String(i), name })));
  return names.map((_, i) => map.get(String(i)));
};

test('sin choques, dos letras (A1)', () => {
  assert.deepEqual(abbr('Mañana', 'Tarde', 'Noche', 'Libre', 'Vacaciones', 'Asuntos propios', 'Baja médica', 'Saliente'),
    ['Ma', 'Ta', 'No', 'Li', 'Va', 'AP', 'BM', 'Sa']);
});

test('si dos coinciden, esas dos pasan a tres letras y el resto sigue igual', () => {
  assert.deepEqual(abbr('Mañana', 'Mantenimiento', 'Tarde'), ['Mañ', 'Man', 'Ta']);
  assert.deepEqual(abbr('Asuntos propios', 'Asistencia personal', 'Noche'), ['APr', 'APe', 'No']);
});

test('una de tres letras no repite otra; si no queda ninguna, un número', () => {
  assert.deepEqual(abbr('Mañana', 'Mañanita'), ['Mañ', 'Maa']);
  assert.deepEqual(abbr('Ma', 'Ma'), ['Ma2', 'Ma3']);
  const all = abbr('Tarde', 'Tardío', 'Tarde larga', 'Turno largo');
  assert.equal(new Set(all.map((a) => a!.toLowerCase())).size, 4, all.join(' '));
});
