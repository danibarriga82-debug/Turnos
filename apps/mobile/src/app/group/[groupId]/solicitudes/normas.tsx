import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Switch, Text, TextInput } from '../../../../ui';
import { api, errorMessage, type AllocationSettings, type Criterion, type DayKind, type Tiebreak } from '../../../../api';
import { fromSpanishDate, toSpanishDate } from '../../../../calendar';
import { Screen } from '../../../../Screen';
import { styles } from '../../../../styles';
import { useLoad } from '../../../../useLoad';
import { themed, tone } from '../../../../theme';

const DAYS: { value: DayKind; label: string; hint: string }[] = [
  { value: 'weekend', label: 'Fines de semana y festivos', hint: 'Si piden un sábado, domingo o festivo, va antes quien menos ha librado.' },
  { value: 'night', label: 'Noches', hint: 'Si el día pedido tienen turno de noche, va antes quien menos noches ha librado.' },
  { value: 'weekend_night', label: 'Noches de fin de semana', hint: 'Se cuentan aparte. Si no lo activas, cuentan como un fin de semana más.' },
  { value: 'other', label: 'Resto de días', hint: 'Los demás días: va antes quien menos ha librado.' },
];

const TIEBREAKS: { value: Tiebreak; label: string }[] = [
  { value: 'total', label: 'Quien menos días ha librado en total este año' },
  { value: 'reason', label: 'Quien menos días ha librado por el mismo motivo que pide' },
  { value: 'none', label: 'Nadie: decido yo' },
];

/** Los permisos por niveles de preferencia, sin las vacaciones, que no se mueven. */
function levelsOf(s: AllocationSettings): string[][] {
  const levels = new Map<number, string[]>();
  for (const t of s.order) {
    if (!t.vacation) levels.set(t.level, [...(levels.get(t.level) ?? []), t.id]);
  }
  return [...levels.entries()].sort(([a], [b]) => a - b).map(([, ids]) => ids);
}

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

  const save = (s: AllocationSettings, change: Partial<{ enabled: boolean; criteria: Criterion[]; seniorityFirst: boolean; tiebreak: Tiebreak; order: string[][] }>) =>
    run(() => api.setAllocation(groupId, {
      enabled: s.enabled, criteria: s.criteria, seniorityFirst: s.seniorityFirst, tiebreak: s.tiebreak, order: levelsOf(s), ...change,
    }));

  /** Sube o baja un nivel entero. */
  function move(s: AllocationSettings, index: number, delta: number) {
    const order = levelsOf(s);
    [order[index], order[index + delta]] = [order[index + delta]!, order[index]!];
    void save(s, { order });
  }

  /** Un nivel pasa a valer lo mismo que el de encima. */
  function merge(s: AllocationSettings, index: number) {
    const order = levelsOf(s);
    order.splice(index - 1, 2, [...order[index - 1]!, ...order[index]!]);
    void save(s, { order });
  }

  /** Un permiso deja de estar igualado: queda justo debajo de los demás. */
  function split(s: AllocationSettings, index: number, id: string) {
    const order = levelsOf(s);
    order.splice(index, 1, order[index]!.filter((x) => x !== id), [id]);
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

  const vacation = data?.order.find((t) => t.vacation);
  const levels = data ? levelsOf(data) : [];
  const nameOf = (id: string) => data?.order.find((t) => t.id === id)?.name ?? '';

  const on = (c: Criterion) => data?.criteria.includes(c) ?? false;
  /** Interruptor de un parámetro de reparto. */
  const toggle = (s: AllocationSettings, c: Criterion, label: string, hint: string) => (
    <View key={c} style={local.toggle}>
      <View style={styles.flex}>
        <Text style={styles.rowTitle}>{label}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
      <Switch accessibilityLabel={label} value={on(c)} disabled={busy}
        onValueChange={(value) => void save(s, { criteria: value ? [...s.criteria, c] : s.criteria.filter((x) => x !== c) })} />
    </View>
  );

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

          <Text style={styles.section}>Qué se tiene en cuenta</Text>
          <Text style={styles.hint}>Activa solo lo que quieras que cuente. Lo que dejes apagado no se tiene en cuenta.</Text>

          {toggle(data, 'reason', 'Orden de los permisos', 'Unos permisos van antes que otros. Si no lo activas, solo las vacaciones van por delante.')}
          {on('reason') && (
            <>
              <Text style={styles.hint}>
                Las vacaciones van siempre primero. Ordena los demás de más a menos preferencia. Si quieres que varios valgan lo
                mismo, pulsa «Igualar con el de arriba».
              </Text>
              {vacation && (
                <View style={local.level}>
                  <Text style={local.position}>1.</Text>
                  <Text style={[styles.rowTitle, styles.flex]}>{vacation.name}</Text>
                </View>
              )}
              {levels.map((ids, i) => {
                const names = ids.map(nameOf).join(' y ');
                const first = i === 0;
                const last = i === levels.length - 1;
                return (
                  <View key={ids.join()} style={local.level}>
                    <Text style={local.position}>{i + (vacation ? 2 : 1)}.</Text>
                    <View style={[styles.flex, local.permits]}>
                      {ids.map((id) => (
                        <View key={id} style={local.permit}>
                          <Text style={[styles.rowTitle, styles.flex]}>{nameOf(id)}</Text>
                          {ids.length > 1 && (
                            <Pressable accessibilityLabel={`Separar ${nameOf(id)}`} disabled={busy} onPress={() => split(data, i, id)}>
                              <Text style={local.save}>Separar</Text>
                            </Pressable>
                          )}
                        </View>
                      ))}
                      {ids.length > 1 && <Text style={styles.hint}>Valen lo mismo.</Text>}
                      {!first && (
                        <Pressable accessibilityLabel={`Igualar ${names} con el de arriba`} disabled={busy} onPress={() => merge(data, i)}>
                          <Text style={local.save}>Igualar con el de arriba</Text>
                        </Pressable>
                      )}
                    </View>
                    <Pressable accessibilityLabel={`Subir ${names}`} disabled={busy || first} onPress={() => move(data, i, -1)}>
                      <Text style={[local.arrow, (busy || first) && local.off]}>▲</Text>
                    </Pressable>
                    <Pressable accessibilityLabel={`Bajar ${names}`} disabled={busy || last} onPress={() => move(data, i, 1)}>
                      <Text style={[local.arrow, (busy || last) && local.off]}>▼</Text>
                    </Pressable>
                  </View>
                );
              })}
              {data.order.length === 0 && <Text style={styles.hint}>Todavía no se puede pedir ningún motivo.</Text>}
            </>
          )}

          <Text style={styles.section}>Días librados este año</Text>
          {DAYS.map((d) => toggle(data, d.value, d.label, d.hint))}
          <Text style={styles.hint}>Marca qué turnos son de noche en «Turnos y ausencias».</Text>

          <Text style={styles.section}>Antigüedad</Text>
          {toggle(data, 'seniority', 'Tener en cuenta la antigüedad', 'Va antes quien lleva más tiempo.')}
          {on('seniority') && (
            <>
              {DAYS.some((d) => on(d.value)) && (
                <>
                  <Text style={local.question}>¿Qué se mira antes?</Text>
                  {[false, true].map((first) => (
                    <Pressable key={String(first)} style={[local.option, data.seniorityFirst === first && local.optionOn]} disabled={busy}
                      onPress={() => data.seniorityFirst !== first && void save(data, { seniorityFirst: first })}>
                      <Text style={[styles.rowTitle, styles.flex]}>
                        {first ? 'La antigüedad y, si empatan, los días librados' : 'Los días librados y, si empatan, la antigüedad'}
                      </Text>
                      {data.seniorityFirst === first && <Text style={local.check}>✓</Text>}
                    </Pressable>
                  ))}
                </>
              )}
              <Text style={styles.hint}>Si a alguien no le pones fecha, cuenta la de entrada en el grupo.</Text>
              {data.people.map((p) => {
                const value = dates[p.userId] ?? (p.seniority ? toSpanishDate(p.seniority) : '');
                const changed = dates[p.userId] !== undefined;
                return (
                  <View key={p.userId} style={local.person}>
                    <View style={styles.flex}>
                      <Text style={styles.rowTitle}>{p.name}</Text>
                      {!p.seniority && (
                        <Text style={styles.hint}>
                          {p.profileDate ? `Según su perfil, ingresó el ${toSpanishDate(p.profileDate)}` : `Entró en el grupo el ${toSpanishDate(p.joinedAt)}`}
                        </Text>
                      )}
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

          <Text style={styles.section}>Si siguen empatados</Text>
          <Text style={styles.hint}>Cuando con todo lo anterior varias personas quedan igual, ¿a quién le toca antes?</Text>
          {TIEBREAKS.map((t) => (
            <Pressable key={t.value} style={[local.option, data.tiebreak === t.value && local.optionOn]} disabled={busy}
              onPress={() => data.tiebreak !== t.value && void save(data, { tiebreak: t.value })}>
              <Text style={[styles.rowTitle, styles.flex]}>{t.label}</Text>
              {data.tiebreak === t.value && <Text style={local.check}>✓</Text>}
            </Pressable>
          ))}
          {data.tiebreak === 'reason' && (
            <Text style={styles.hint}>
              Los permisos que están al mismo nivel en el orden cuentan como el mismo. Si aun así empatan, se miran los días
              librados por los permisos de los niveles de debajo, de uno en uno.
            </Text>
          )}
          {data.tiebreak !== 'none' && <Text style={styles.hint}>Las vacaciones y las bajas no cuentan para desempatar.</Text>}
          <Text style={styles.hint}>Si después de todo sigue habiendo empate, la app te lo dice y decides tú.</Text>
        </>
      )}
    </Screen>
  );
}

const local = themed(() => StyleSheet.create({
  level: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderColor: tone('#dde5f3'), borderRadius: 10 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  question: { fontWeight: '600', marginTop: 4 },
  permits: { gap: 8 },
  permit: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  position: { width: 24, fontSize: 16, fontWeight: '600', color: tone('#555') },
  arrow: { fontSize: 18, color: tone('#1a5cf6'), paddingHorizontal: 8 },
  off: { color: tone('#c5ccd6') },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderColor: tone('#dde5f3'), borderRadius: 10 },
  optionOn: { borderColor: tone('#1a5cf6'), backgroundColor: tone('#e8effe') },
  check: { color: tone('#1a5cf6'), fontSize: 18, fontWeight: '700' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  date: { width: 130, textAlign: 'center' },
  save: { color: tone('#1a5cf6'), fontSize: 15 },
}));
