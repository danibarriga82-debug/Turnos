import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../../../ui';
import { api } from '../../../../api';
import { Screen } from '../../../../Screen';
import { ShiftChip } from '../../../../ShiftChip';
import { styles } from '../../../../styles';
import { colors, themed, tone } from '../../../../theme';
import { useLoad } from '../../../../useLoad';

/**
 * Histórico de una persona en un año: las noches, noches de fin de semana y
 * fines de semana que ha librado, y los días de cada permiso. Lo ve la propia
 * persona y quien administra el grupo.
 */
export default function MemberSummaryScreen() {
  // `ficticio`: es un empleado ficticio, no una persona (solo para quien administra).
  const { groupId, userId, ficticio } = useLocalSearchParams<{ groupId: string; userId: string; ficticio?: string }>();
  const placeholder = ficticio === '1';
  const [year, setYear] = useState(new Date().getFullYear());
  const { data, error } = useLoad(async () => {
    const [summary, types, me] = await Promise.all([
      placeholder ? api.placeholderSummary(groupId, userId, year) : api.memberSummary(groupId, userId, year),
      api.shiftTypes(groupId), api.me()]);
    return { summary, types, mine: !placeholder && me.id === userId };
  }, [groupId, userId, year, placeholder]);

  const title = data ? (data.mine ? 'Tu histórico' : data.summary.name) : 'Histórico';
  const off = data?.summary.daysOff;
  const rows = off ? [
    { label: 'Noches', value: off.night },
    { label: 'Noches de fin de semana o festivo', value: off.weekendNight },
    { label: 'Fines de semana y festivos', value: off.weekend },
    { label: 'Otros días', value: off.other },
  ] : [];

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Histórico' }} />
      <Text style={styles.title}>{title}</Text>
      <View style={local.yearRow}>
        <Pressable accessibilityLabel="Año anterior" onPress={() => setYear(year - 1)} style={local.arrow}><Text style={local.arrowText}>‹</Text></Pressable>
        <Text style={[styles.section, local.year]}>{year}</Text>
        <Pressable accessibilityLabel="Año siguiente" onPress={() => setYear(year + 1)} style={local.arrow}><Text style={local.arrowText}>›</Text></Pressable>
      </View>
      {error && <Text style={styles.error}>{error}</Text>}
      {!data && !error && <ActivityIndicator />}
      {data && (
        <>
          <Text style={styles.section}>Días librados</Text>
          <View style={local.card}>
            {rows.map((r, i) => (
              <View key={r.label} style={[local.line, i > 0 && local.divider]}>
                <Text style={[styles.rowTitle, styles.flex]}>{r.label}</Text>
                <Text style={local.number}>{r.value}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.hint}>Días con un permiso, como vacaciones o asuntos propios. Una noche es un día en que le tocaba turno de noche. No cuentan «Libre», el saliente de noche ni las bajas.</Text>

          <Text style={styles.section}>Permisos</Text>
          <View style={local.card}>
            {data.summary.permissions.map((p, i) => {
              const type = data.types.find((t) => t.id === p.shiftTypeId);
              if (!type) return null;
              return (
                <View key={p.shiftTypeId} style={[local.line, i > 0 && local.divider]}>
                  <ShiftChip type={type} size={28} />
                  <Text style={[styles.rowTitle, styles.flex]}>{type.name}{type.archived ? ' (retirado)' : ''}</Text>
                  <Text style={local.number}>{p.days}</Text>
                </View>
              );
            })}
          </View>
          <Text style={styles.hint}>Días de cada permiso que tiene en el cuadrante ese año.</Text>
        </>
      )}
    </Screen>
  );
}

const local = themed(() => StyleSheet.create({
  yearRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 24 },
  year: { marginTop: 0 },
  arrow: { paddingHorizontal: 12, paddingVertical: 4 },
  arrowText: { fontSize: 28, color: colors.blue },
  card: { borderWidth: 1, borderColor: tone('#dde5f3'), borderRadius: 12, paddingHorizontal: 12, marginTop: 8, marginBottom: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  divider: { borderTopWidth: 1, borderTopColor: tone('#eef1f6') },
  number: { fontSize: 20, fontWeight: '700', color: colors.navy, minWidth: 32, textAlign: 'right' },
}));
