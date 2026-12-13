import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../../../ui';
import { api, errorMessage, type BalanceCounts, type ShiftType } from '../../../api';
import { balanceText } from '../../../requests';
import { Screen } from '../../../Screen';
import { ShiftChip } from '../../../ShiftChip';
import { styles } from '../../../styles';
import { useLoad } from '../../../useLoad';
import { themed, tone } from '../../../theme';

const COUNTS: { value: BalanceCounts; label: string; hint: string }[] = [
  { value: 'work_days', label: 'Días de trabajo', hint: 'Solo descuenta los días que a la persona le tocaba trabajar.' },
  { value: 'calendar_days', label: 'Días naturales', hint: 'Descuenta todos los días, trabaje o no.' },
];

/** Saldos de días del grupo un año (R3, R4). */
export default function BalancesScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const [year, setYear] = useState(new Date().getFullYear());
  const { data, error, setError, reload } = useLoad(async () => {
    const [balances, types, me] = await Promise.all([api.balances(groupId, year), api.shiftTypes(groupId), api.me()]);
    return { balances, types, meId: me.id };
  }, [groupId, year]);
  const [editing, setEditing] = useState<{ userId: string; shiftTypeId: string; days: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      setEditing(null);
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function saveAllowance() {
    if (!editing) return;
    const days = Number(editing.days.trim());
    if (editing.days.trim() === '' || !Number.isInteger(days) || days < 0 || days > 366) {
      return setError('Escribe un número de días entre 0 y 366');
    }
    void run(() => api.setAllowance(groupId, editing.userId, editing.shiftTypeId, year, days));
  }

  if (!data && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  const balances = data?.balances;
  const typeOf = (id: string): ShiftType | undefined => data?.types.find((t) => t.id === id);
  const tracked = data?.types.filter((t) => t.kind === 'absence' && t.annualDays !== null && !t.archived) ?? [];

  return (
    <Screen>
      <View style={local.yearRow}>
        <Pressable accessibilityLabel="Año anterior" onPress={() => setYear(year - 1)} style={local.arrow}><Text style={local.arrowText}>‹</Text></Pressable>
        <Text style={[styles.section, local.year]}>{year}</Text>
        <Pressable accessibilityLabel="Año siguiente" onPress={() => setYear(year + 1)} style={local.arrow}><Text style={local.arrowText}>›</Text></Pressable>
      </View>
      {error && <Text style={styles.error}>{error}</Text>}

      {balances && tracked.length === 0 && (
        <Text style={styles.hint}>
          {balances.canConfigure
            ? 'Ninguna ausencia tiene días al año todavía. Ponlos en «Turnos y ausencias», en cada ausencia (por ejemplo, 22 días de vacaciones).'
            : 'En este grupo las ausencias no llevan saldo de días.'}
        </Text>
      )}

      {balances && tracked.length > 0 && balances.people.map((person) => {
        const own = person.userId === data?.meId;
        return (
          <View key={person.userId} style={local.person}>
            {(balances.canConfigure || balances.people.length > 1) && <Text style={local.name}>{person.name}{own ? ' (tú)' : ''}</Text>}
            {person.items.map((item) => {
              const type = typeOf(item.shiftTypeId);
              const isEditing = editing?.userId === person.userId && editing.shiftTypeId === item.shiftTypeId;
              return (
                <View key={item.shiftTypeId} style={local.item}>
                  <View style={local.itemTop}>
                    {type && <ShiftChip type={type} />}
                    <View style={styles.flex}>
                      <Text style={styles.rowTitle}>{type?.name}</Text>
                      <Text style={[local.detail, item.remaining < 0 && styles.danger]}>{balanceText(item, own)}</Text>
                      {item.adjusted && <Text style={styles.hint}>Ajustado a esta persona (el grupo tiene {type?.annualDays}).</Text>}
                    </View>
                    {balances.canConfigure && !isEditing && (
                      <Pressable onPress={() => setEditing({ userId: person.userId, shiftTypeId: item.shiftTypeId, days: String(item.allowed) })}>
                        <Text style={local.change}>Ajustar</Text>
                      </Pressable>
                    )}
                  </View>
                  {isEditing && (
                    <View style={local.editor}>
                      <Text style={styles.hint}>Días de {type?.name.toLowerCase()} para {own ? 'ti' : person.name} en {year}:</Text>
                      <View style={styles.actions}>
                        <TextInput style={[styles.input, local.days]} value={editing.days} keyboardType="number-pad" maxLength={3}
                          onChangeText={(days) => setEditing({ ...editing, days })} />
                        <Pressable style={[styles.button, styles.flex]} disabled={busy} onPress={saveAllowance}>
                          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Guardar</Text>}
                        </Pressable>
                      </View>
                      <View style={styles.actions}>
                        {item.adjusted && (
                          <Pressable disabled={busy} onPress={() => void run(() => api.setAllowance(groupId, person.userId, item.shiftTypeId, year, null))}>
                            <Text style={local.change}>Volver a los {type?.annualDays} del grupo</Text>
                          </Pressable>
                        )}
                        <Pressable onPress={() => setEditing(null)}><Text style={local.cancel}>Cancelar</Text></Pressable>
                      </View>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        );
      })}

      {balances?.canConfigure && (
        <>
          <Text style={styles.section}>Qué días se descuentan</Text>
          {COUNTS.map((c) => (
            <Pressable key={c.value} style={[local.option, balances.counts === c.value && local.optionOn]} disabled={busy}
              onPress={() => balances.counts !== c.value && void run(() => api.setBalanceCounts(groupId, c.value))}>
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>{c.label}</Text>
                <Text style={styles.hint}>{c.hint}</Text>
              </View>
              {balances.counts === c.value && <Text style={local.check}>✓</Text>}
            </Pressable>
          ))}
          <Text style={styles.hint}>
            Cuenta todo lo que hay en el cuadrante, tanto lo aprobado en solicitudes como lo puesto a mano. Los días de
            trabajo se miran con el turno que tenía la persona antes de ponerle la ausencia.
          </Text>
        </>
      )}
    </Screen>
  );
}

const local = themed(() => StyleSheet.create({
  yearRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 24 },
  year: { marginTop: 0 },
  arrow: { paddingHorizontal: 12, paddingVertical: 4 },
  arrowText: { fontSize: 28, color: tone('#1a5cf6') },
  person: { gap: 8, marginTop: 8 },
  name: { fontSize: 17, fontWeight: '600' },
  item: { borderWidth: 1, borderColor: tone('#dde5f3'), borderRadius: 12, padding: 12, gap: 8 },
  itemTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  detail: { fontSize: 14, color: tone('#333') },
  change: { color: tone('#1a5cf6'), fontSize: 15 },
  cancel: { color: tone('#777'), fontSize: 15, marginLeft: 'auto' },
  editor: { gap: 6 },
  days: { width: 90, textAlign: 'center' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderColor: tone('#dde5f3'), borderRadius: 10 },
  optionOn: { borderColor: tone('#1a5cf6'), backgroundColor: tone('#e8effe') },
  check: { color: tone('#1a5cf6'), fontSize: 18, fontWeight: '700' },
}));
