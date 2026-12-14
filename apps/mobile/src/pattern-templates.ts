import type { ShiftType } from './api';

/**
 * Ciclos ya preparados (P5): al crear un ciclo nuevo se puede partir de uno de
 * estos. Cada paso dice qué turno toca; se busca en los turnos del grupo.
 */
type Step = 'M' | 'T' | 'N' | 'S' | 'L';

export interface PatternTemplate {
  key: string;
  name: string;
  description: string;
  /** Ciclos de semanas: deben empezar en lunes para que los fines de semana caigan bien. */
  startsMonday: boolean;
  steps: Step[];
}

const times = (step: Step, n: number): Step[] => Array.from({ length: n }, () => step);

export const PATTERN_TEMPLATES: PatternTemplate[] = [
  {
    key: 'weekdays', name: 'Lunes a viernes', startsMonday: true,
    description: 'De lunes a viernes de mañana y el fin de semana libre.',
    steps: [...times('M', 5), ...times('L', 2)],
  },
  {
    key: '6x6', name: '6x6', startsMonday: false,
    description: 'Dos mañanas, dos tardes, dos noches, saliente y cinco libres.',
    steps: ['M', 'M', 'T', 'T', 'N', 'N', 'S', ...times('L', 5)],
  },
  {
    key: '2x4', name: '2x4 noches', startsMonday: false,
    description: 'Dos noches, saliente y tres libres.',
    steps: ['N', 'N', 'S', ...times('L', 3)],
  },
  {
    key: 'afternoon-morning', name: 'Tarde/mañana', startsMonday: true,
    description: 'De lunes a viernes de mañana y el fin de semana libre; luego, de lunes a domingo de tarde, y siete días libres.',
    steps: [...times('M', 5), ...times('L', 2), ...times('T', 7), ...times('L', 7)],
  },
];

const plain = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** El turno del grupo para cada paso: por su nombre (Mañana, Tarde, Noche) o por ser Libre o Saliente. */
export function typeForStep(step: Step, types: ShiftType[]): ShiftType | undefined {
  const active = types.filter((t) => !t.archived);
  const byName = (...names: string[]) => active.find((t) => t.kind === 'shift' && names.includes(plain(t.name)));
  switch (step) {
    case 'M': return byName('manana', 'mananas');
    case 'T': return byName('tarde', 'tardes');
    case 'N': return byName('noche', 'noches') ?? active.find((t) => t.kind === 'shift' && t.isNight);
    case 'S': return active.find((t) => t.systemKey === 'post_night') ?? active.find((t) => t.kind === 'absence' && plain(t.name) === 'saliente');
    case 'L': return active.find((t) => t.systemKey === 'free') ?? active.find((t) => t.kind === 'absence' && plain(t.name) === 'libre');
  }
}

const STEP_NAMES: Record<Step, string> = { M: 'Mañana', T: 'Tarde', N: 'Noche', S: 'Saliente', L: 'Libre' };

/** Los turnos del ciclo en el grupo, o los nombres de los que faltan. */
export function resolveTemplate(template: PatternTemplate, types: ShiftType[]): { steps: ShiftType[] } | { missing: string[] } {
  const steps = template.steps.map((s) => typeForStep(s, types));
  const missing = [...new Set(template.steps.filter((_, i) => !steps[i]).map((s) => STEP_NAMES[s]))];
  return missing.length ? { missing } : { steps: steps as ShiftType[] };
}

/**
 * Si un ciclo guardado es uno de los preparados que van por semanas (con los
 * turnos de este grupo): entonces tiene que empezar en lunes.
 */
export function isWeeklyPattern(steps: string[], types: ShiftType[]): boolean {
  return PATTERN_TEMPLATES.some((t) => {
    if (!t.startsMonday || t.steps.length !== steps.length) return false;
    const resolved = resolveTemplate(t, types);
    return 'steps' in resolved && resolved.steps.every((type, i) => type.id === steps[i]);
  });
}
