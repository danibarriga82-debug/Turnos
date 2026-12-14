import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Text, TextInput } from '../../../../ui';
import { showAlert } from '../../../../alert';
import { api, errorMessage, type PatternTarget } from '../../../../api';
import { addDays, fromSpanishDate, nextMonday, toSpanishDate, todayKey, weekdayOf } from '../../../../calendar';
import { Screen } from '../../../../Screen';
import { styles } from '../../../../styles';
import { useLoad } from '../../../../useLoad';
import { isWeeklyPattern } from '../../../../pattern-templates';
import { tone } from '../../../../theme';

/**
 * Aplicar un ciclo (P1 a P3): a quién, desde qué día y hasta cuándo. Si hay
 * días cambiados a mano, se avisa y el administrador elige (P2).
 */
export default function ApplyPatternScreen() {
  const { groupId, patternId, monday } = useLocalSearchParams<{ groupId: string; patternId: string; monday?: string }>();
  // Ciclos de semanas (P5): empiezan en lunes. Se sabe al venir de «Usar este
  // ciclo» o, desde la lista, porque es uno de los preparados que van por semanas.
  const [weeklyFound, setWeeklyFound] = useState(false);
  const weekly = monday === '1' || weeklyFound;
  const router = useRouter();
  const today = todayKey();
  const [from, setFrom] = useState(toSpanishDate(weekly ? nextMonday(today) : today));
  const [to, setTo] = useState(toSpanishDate(addDays(today, 364)));
  const [target, setTarget] = useState<{ key: string; value: PatternTarget; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { data, error: loadError } = useLoad(async () => {
    const [group, patterns, roster, types] = await Promise.all([
      api.group(groupId), api.patterns(groupId), api.roster(groupId, today, today), api.shiftTypes(groupId)]);
    const pattern = patterns.find((p) => p.id === patternId);
    if (monday !== '1' && pattern && isWeeklyPattern(pattern.steps, types)) {
      setWeeklyFound(true);
      // La fecha de inicio propuesta pasa al lunes, si nadie la ha cambiado aún.
      setFrom((current) => (current === toSpanishDate(today) ? toSpanishDate(nextMonday(today)) : current));
    }
    return { group, pattern, roster };
  }, [groupId, patternId]);

  if (!data) return <Screen>{loadError ? <Text style={styles.error}>{loadError}</Text> : <ActivityIndicator />}</Screen>;
  if (!data.pattern) return <Screen><Text style={styles.error}>Ciclo no encontrado</Text></Screen>;
  const pattern = data.pattern;

  // P3: en «mismo turno para todos», al turno del grupo; en «turnos distintos», a una persona o ficticio.
  const shared = data.group.settings.rosterMode === 'shared';
  const options: { key: string; value: PatternTarget; name: string }[] = shared
    ? [{ key: 'plan', value: { kind: 'group' }, name: 'Turno del grupo (todos)' }]
    : [
      ...data.roster.members.map((m) => ({ key: `u:${m.id}`, value: { kind: 'user', id: m.id } as PatternTarget, name: m.name })),
      ...data.roster.placeholders.filter((p) => !p.archived)
        .map((p) => ({ key: `p:${p.id}`, value: { kind: 'placeholder', id: p.id } as PatternTarget, name: `${p.name} (ficticio)` })),
    ];
  const chosen = target ?? (options.length === 1 ? options[0]! : null);

  async function apply(keepManual: boolean, start: string, end: string) {
    setBusy(true);
    try {
      const { filled } = await api.applyPattern(groupId, pattern.id, chosen!.value, start, end, keepManual);
      showAlert('Listo', `Se han rellenado ${filled} días de ${chosen!.name}.`, [{ text: 'Vale', onPress: () => router.back() }]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    setError(null);
    const startDay = fromSpanishDate(from);
    const endDay = fromSpanishDate(to);
    if (!chosen) return setError('Elige a quién se aplica');
    if (!startDay || !endDay) return setError('Escribe las fechas así: 15/03/2027');
    if (endDay < startDay) return setError('El día final no puede ser anterior al de inicio');
    if (weekly && weekdayOf(startDay) !== 0) return setError('Este ciclo va por semanas: el primer día tiene que ser un lunes, para que los fines de semana caigan en sábado y domingo');
    setBusy(true);
    try {
      const { conflicts } = await api.previewPattern(groupId, pattern.id, chosen.value, startDay, endDay);
      setBusy(false);
      if (conflicts === 0) return apply(true, startDay, endDay);
      showAlert(
        `Hay ${conflicts} ${conflicts === 1 ? 'día cambiado' : 'días cambiados'} a mano`,
        'En ese periodo hay días que pusiste a mano. ¿Qué hago con ellos?',
        [
          { text: 'Respetarlos', onPress: () => apply(true, startDay, endDay) },
          { text: 'Sustituirlos por el ciclo', style: 'destructive', onPress: () => apply(false, startDay, endDay) },
          { text: 'Cancelar', style: 'cancel' },
        ],
      );
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Text style={styles.title}>{pattern.name}</Text>
      <Text style={styles.subtitle}>Ciclo de {pattern.steps.length} días que se repite en bucle</Text>

      <Text style={styles.section}>¿A quién?</Text>
      {options.length === 0 && (
        <Text style={styles.hint}>No hay nadie a quien aplicarlo. Añade empleados ficticios en el cuadrante o invita a alguien.</Text>
      )}
      {options.map((o) => (
        <Pressable key={o.key} style={[styles.row, styles.actions, chosen?.key === o.key && { backgroundColor: tone('#e8effe') }]}
          onPress={() => setTarget(o)}>
          <Text style={[styles.rowTitle, styles.flex]}>{o.name}</Text>
          {chosen?.key === o.key && <Text style={{ fontSize: 18, color: tone('#1a5cf6'), fontWeight: '700' }}>✓</Text>}
        </Pressable>
      ))}
      {shared && <Text style={styles.hint}>El grupo está en «mismo turno para todos»: el ciclo va al turno del grupo y vale para todos.</Text>}

      <Text style={styles.section}>¿Cuándo?</Text>
      <View style={styles.actions}>
        <View style={styles.flex}>
          <Text style={styles.hint}>Primer día del ciclo</Text>
          <TextInput style={styles.input} value={from} onChangeText={setFrom} keyboardType="numbers-and-punctuation" maxLength={10} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.hint}>Hasta el día</Text>
          <TextInput style={styles.input} value={to} onChangeText={setTo} keyboardType="numbers-and-punctuation" maxLength={10} />
        </View>
      </View>
      <Text style={styles.hint}>
        {weekly ? 'Este ciclo va por semanas: el primer día tiene que ser un lunes. ' : ''}El primer día empieza por el primer paso del ciclo. Como mucho, unos tres años de una vez.
      </Text>

      {error && <Text style={styles.error}>{error}</Text>}
      <Pressable style={styles.button} disabled={busy || !chosen} onPress={start}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Aplicar</Text>}
      </Pressable>
    </Screen>
  );
}
