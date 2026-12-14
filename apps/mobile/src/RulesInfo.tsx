import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './ui';
import type { DayKind, GroupRules } from './api';
import { themed, tone } from './theme';

const DAY_NAMES: Record<DayKind, string> = {
  weekend: 'fines de semana y festivos',
  night: 'noches',
  weekend_night: 'noches de fin de semana',
  other: 'el resto de días',
};

/** Cómo se cuentan los días librados para el reparto (R9c). */
export const COUNTING =
  'Las vacaciones y los asuntos propios se cuentan por año natural (del 1 de enero al 31 de diciembre del año del día pedido). ' +
  'El resto de permisos, en los 12 meses anteriores al día pedido. Las bajas no cuentan.';

/** Las normas para librar del grupo, en frases, para cualquiera (R9c). */
export function rulesSentences(r: GroupRules): string[] {
  if (!r.dailyLimit) return ['En este grupo no hay límite de personas libres al día.'];
  const out = [`Pueden librar ${r.dailyLimit} ${r.dailyLimit === 1 ? 'persona' : 'personas'} el mismo día.`];
  if (!r.enabled) return [...out, 'Si lo piden más, decide el administrador.'];
  const steps: string[] = [];
  steps.push(r.criteria.includes('reason') && r.order.length > 0
    ? `El motivo: primero las vacaciones y luego ${r.order.map((level) => level.join(' o ')).join(', después ')}${r.order.some((l) => l.length > 1) ? ' (los unidos con «o» valen igual)' : ''}.`
    : 'Las vacaciones van siempre primero.');
  const days = (Object.keys(DAY_NAMES) as DayKind[]).filter((k) => r.criteria.includes(k));
  const daysStep = days.length > 0 ? `Quien menos ha librado ese tipo de día (se miran: ${days.map((k) => DAY_NAMES[k]).join(', ')}).` : null;
  const seniorityStep = r.criteria.includes('seniority') ? 'La antigüedad: va antes quien lleva más tiempo.' : null;
  for (const step of r.seniorityFirst ? [seniorityStep, daysStep] : [daysStep, seniorityStep]) if (step) steps.push(step);
  if (r.tiebreak === 'total') steps.push('Si empatan, quien menos días ha librado en total (sin vacaciones ni bajas).');
  if (r.tiebreak === 'reason') steps.push('Si empatan, quien menos días ha librado por el mismo motivo (sin vacaciones ni bajas).');
  steps.push('Si aun así empatan, decide el administrador.');
  return [...out, 'Si lo piden más, la app propone a quién le toca mirando, por este orden:', ...steps.map((s, i) => `${i + 1}. ${s}`)];
}

/** Recuadro plegable «¿Cómo se decide quién libra?» (R9c). */
export function RulesInfo({ rules }: { rules: GroupRules }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={info.box}>
      <Pressable accessibilityRole="button" onPress={() => setOpen(!open)} style={info.head}>
        <Text style={info.title}>ⓘ  ¿Cómo se decide quién libra?</Text>
        <Text style={info.arrow}>{open ? '▲' : '▼'}</Text>
      </Pressable>
      {open && (
        <View style={info.body}>
          {rulesSentences(rules).map((line) => <Text key={line} style={info.line}>{line}</Text>)}
          {rules.dailyLimit && rules.enabled ? <Text style={info.note}>{COUNTING}</Text> : null}
          {rules.dailyLimit ? <Text style={info.note}>Es una propuesta: la decisión final es del administrador.</Text> : null}
        </View>
      )}
    </View>
  );
}

const info = themed(() => StyleSheet.create({
  box: { borderRadius: 12, borderWidth: 1, borderColor: tone('#dde5f3'), backgroundColor: tone('#f4f7fb') },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12 },
  title: { fontSize: 15, fontWeight: '700', color: tone('#0a1a4f') },
  arrow: { fontSize: 12, color: tone('#5b6b8c') },
  body: { paddingHorizontal: 12, paddingBottom: 12, gap: 6 },
  line: { fontSize: 14, color: tone('#333'), lineHeight: 20 },
  note: { fontSize: 12, color: tone('#5b6b8c'), lineHeight: 17 },
}));
