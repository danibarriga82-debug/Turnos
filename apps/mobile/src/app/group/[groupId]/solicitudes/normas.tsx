import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { api, errorMessage, type AllocationRule, type AllocationSettings } from '../../../../api';
import { fromSpanishDate, toSpanishDate } from '../../../../calendar';
import { Screen } from '../../../../Screen';
import { styles } from '../../../../styles';
import { useLoad } from '../../../../useLoad';

const RULES: { value: AllocationRule; label: string; hint: string }[] = [
  { value: 'days_off_then_seniority', label: 'Días librados y, si empatan, antigüedad',
    hint: 'Primero quien menos ha librado ese tipo de día; a igualdad, quien tiene más antigüedad.' },
  { value: 'days_off', label: 'Solo días librados', hint: 'Quien menos ha librado ese tipo de día.' },
  { value: 'seniority_then_days_off', label: 'Antigüedad y, si empatan, días librados',
    hint: 'Primero quien tiene más antigüedad; a igualdad, quien menos ha librado.' },
  { value: 'seniority', label: 'Solo antigüedad', hint: 'Quien tiene más antigüedad.' },
];

/** Normas de reparto (R8, R9): qué cuenta cuando un día hay más solicitudes que plazas. */
export default function AllocationScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const { data, error, setError, reload } = useLoad(() => api.allocation(groupId), [groupId]);
  const [busy, setBusy] = useState(false);
  const [dates, setDates] = useState<Record<string, string>>({});

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const save = (s: AllocationSettings, change: Partial<{ enabled: boolean; rule: AllocationRule; order: string[] }>) =>
    run(() => api.setAllocation(groupId, { enabled: s.enabled, rule: s.rule, order: s.order.map((t) => t.id), ...change }));

  function move(s: AllocationSettings, index: number, delta: number) {
    const order = s.order.map((t) => t.id);
    [order[index], order[index + delta]] = [order[index + delta]!, order[index]!];
    void save(s, { order });
  }

  function saveSeniority(userId: string) {
    const text = dates[userId]?.trim() ?? '';
    const day = text === '' ? null : fromSpanishDate(text);
    if (text !== '' && !day) return setError('Escribe la fecha como DD/MM/AAAA, o déjala vacía');
    void run(async () => {
      await api.setSeniority(groupId, userId, day);
      setDates((d) => { const { [userId]: _, ...rest } = d; return rest; });
    });
  }

  if (!data && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  return (
    <Screen>
      {error && <Text style={styles.error}>{error}</Text>}
      {data && (
        <>
          <View style={styles.actions}>
            <Text style={[styles.rowTitle, styles.flex]}>Usar las normas de reparto</Text>
            <Switch value={data.enabled} disabled={busy} onValueChange={(enabled) => void save(data, { enabled })} />
          </View>
          <Text style={styles.hint}>
            Cuando un día hay más solicitudes que el límite de personas libres, la app ordena a quienes lo han pedido y marca a
            quién le tocaría librar. La decisión es siempre tuya: puedes aprobar a otras personas.
          </Text>

          <Text style={styles.section}>1. Por motivo</Text>
          <Text style={styles.hint}>Las vacaciones van siempre primero. Ordena los demás permisos de más a menos preferencia.</Text>
          {data.order.map((t, i) => (
            <View key={t.id} style={local.row}>
              <Text style={local.position}>{i + 1}.</Text>
              <Text style={[styles.rowTitle, styles.flex]}>{t.name}</Text>
              {!t.vacation && (
                <>
                  <Pressable accessibilityLabel={`Subir ${t.name}`} disabled={busy || i <= 1} onPress={() => move(data, i, -1)}>
                    <Text style={[local.arrow, (busy || i <= 1) && local.off]}>▲</Text>
                  </Pressable>
                  <Pressable accessibilityLabel={`Bajar ${t.name}`} disabled={busy || i === data.order.length - 1} onPress={() => move(data, i, 1)}>
                    <Text style={[local.arrow, (busy || i === data.order.length - 1) && local.off]}>▼</Text>
                  </Pressable>
                </>
              )}
            </View>
          ))}
          {data.order.length === 0 && <Text style={styles.hint}>Todavía no se puede pedir ningún motivo.</Text>}

          <Text style={styles.section}>2. Entre quienes piden por el mismo motivo</Text>
          {RULES.map((r) => (
            <Pressable key={r.value} style={[local.option, data.rule === r.value && local.optionOn]} disabled={busy}
              onPress={() => data.rule !== r.value && void save(data, { rule: r.value })}>
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>{r.label}</Text>
                <Text style={styles.hint}>{r.hint}</Text>
              </View>
              {data.rule === r.value && <Text style={local.check}>✓</Text>}
            </Pressable>
          ))}
          <Text style={styles.hint}>
            Los días librados se cuentan en el año y por tipo de día: fines de semana (los festivos cuentan como fin de semana),
            noches, noches de fin de semana y resto de días. Si alguien pide un sábado, se mira cuántos fines de semana ha librado.
            Marca qué turnos son de noche en «Turnos y ausencias».
          </Text>

          <Text style={styles.section}>Antigüedad</Text>
          <Text style={styles.hint}>Si no pones una fecha, cuenta la de entrada en el grupo.</Text>
          {data.people.map((p) => {
            const value = dates[p.userId] ?? (p.seniority ? toSpanishDate(p.seniority) : '');
            const changed = dates[p.userId] !== undefined;
            return (
              <View key={p.userId} style={local.person}>
                <View style={styles.flex}>
                  <Text style={styles.rowTitle}>{p.name}</Text>
                  {!p.seniority && <Text style={styles.hint}>Entró el {toSpanishDate(p.joinedAt)}</Text>}
                </View>
                <TextInput style={[styles.input, local.date]} value={value} placeholder="DD/MM/AAAA" maxLength={10}
                  keyboardType="numbers-and-punctuation" onChangeText={(text) => setDates({ ...dates, [p.userId]: text })} />
                {changed && (
                  <Pressable disabled={busy} onPress={() => saveSeniority(p.userId)}>
                    <Text style={local.save}>Guardar</Text>
                  </Pressable>
                )}
              </View>
            );
          })}
        </>
      )}
    </Screen>
  );
}

const local = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#eef1f5' },
  position: { width: 24, fontSize: 16, fontWeight: '600', color: '#555' },
  arrow: { fontSize: 18, color: '#1f6feb', paddingHorizontal: 8 },
  off: { color: '#c5ccd6' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderColor: '#d8dee6', borderRadius: 10 },
  optionOn: { borderColor: '#1f6feb', backgroundColor: '#eaf2ff' },
  check: { color: '#1f6feb', fontSize: 18, fontWeight: '700' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  date: { width: 130, textAlign: 'center' },
  save: { color: '#1f6feb', fontSize: 15 },
});
