import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Text } from '../../../ui';
import { api } from '../../../api';
import { Dropdown } from '../../../Dropdown';
import { Screen } from '../../../Screen';
import { styles } from '../../../styles';
import { colors, themed, tone } from '../../../theme';
import { useLoad } from '../../../useLoad';

const APPROVED = '#2e7d32';
const approved = (n: number) => `${n} ${n === 1 ? 'aprobado' : 'aprobados'}`;
const pending = (n: number) => `${n} ${n === 1 ? 'pendiente' : 'pendientes'}`;
const PENDING = '#f2b705';

/**
 * Comparativa entre empleados (R11b), para quien aprueba: los días pedidos en
 * un año por cada uno, separando los aprobados de los pendientes de aprobar.
 */
export default function CompareScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [typeId, setTypeId] = useState<string | undefined>(undefined);
  const { data, error } = useLoad(() => api.compare(groupId, year), [groupId, year]);

  if (!data && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  // Los días de cada uno: de un permiso, o de todos sumados.
  const people = (data?.people ?? []).map((p) => {
    const items = p.items.filter((i) => !typeId || i.shiftTypeId === typeId);
    return {
      ...p, items,
      approved: items.reduce((n, i) => n + i.approved, 0),
      pending: items.reduce((n, i) => n + i.pending, 0),
    };
  }).sort((a, b) => b.approved + b.pending - (a.approved + a.pending) || a.name.localeCompare(b.name));
  const max = Math.max(1, ...people.map((p) => p.approved + p.pending));
  const typeName = (id: string) => data?.types.find((t) => t.id === id)?.name ?? '';
  const years = [...new Set([new Date().getFullYear(), year, ...(data?.years ?? [])])].sort((a, b) => b - a);

  return (
    <Screen>
      {error && <Text style={styles.error}>{error}</Text>}
      <Text style={styles.hint}>Días pedidos por cada empleado en el año, separando los aprobados de los que aún no se han aprobado.</Text>
      <View style={local.filters}>
        <View style={{ flex: 1 }}>
          <Dropdown label="Año" value={year} options={years.map((y) => ({ value: y, text: String(y) }))} onChange={setYear} />
        </View>
        <View style={{ flex: 2 }}>
          <Dropdown label="Permiso" value={typeId}
            options={[{ value: undefined, text: 'Todos los permisos' }, ...(data?.types ?? []).map((t) => ({ value: t.id as string | undefined, text: t.name }))]}
            onChange={setTypeId} />
        </View>
      </View>

      <View style={local.legend}>
        <View style={[local.dot, { backgroundColor: APPROVED }]} /><Text style={local.legendText}>Aprobados</Text>
        <View style={[local.dot, { backgroundColor: PENDING }]} /><Text style={local.legendText}>Pendientes de aprobar</Text>
      </View>

      {data && people.length === 0 && <Text style={local.empty}>No hay empleados en el grupo.</Text>}
      {data && people.map((p) => (
        <View key={p.id} style={local.card}>
          <View style={local.head}>
            <Text style={local.name} numberOfLines={1}>{p.name}</Text>
            <Text style={local.total}>{p.approved + p.pending} {p.approved + p.pending === 1 ? 'día' : 'días'}</Text>
          </View>
          <View style={local.track}>
            {p.approved > 0 && <View style={{ width: `${(p.approved / max) * 100}%`, backgroundColor: APPROVED }} />}
            {p.pending > 0 && <View style={{ width: `${(p.pending / max) * 100}%`, backgroundColor: PENDING }} />}
          </View>
          <Text style={styles.hint}>
            <Text style={{ color: tone(APPROVED), fontWeight: '600' }}>{approved(p.approved)}</Text>
            {'  ·  '}
            <Text style={{ color: tone('#9a6b00'), fontWeight: '600' }}>{pending(p.pending)}</Text>
          </Text>
          {/* Con todos los permisos, el detalle de cada uno. */}
          {!typeId && p.items.length > 0 && (
            <View style={local.items}>
              {p.items.map((i) => (
                <Text key={i.shiftTypeId} style={styles.hint}>
                  {typeName(i.shiftTypeId)}: {approved(i.approved)}{i.pending > 0 ? ` + ${pending(i.pending)}` : ''}
                </Text>
              ))}
            </View>
          )}
        </View>
      ))}
    </Screen>
  );
}

const local = themed(() => StyleSheet.create({
  filters: { flexDirection: 'row', gap: 10 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  dot: { width: 12, height: 12, borderRadius: 3 },
  legendText: { fontSize: 13, color: colors.muted, marginRight: 10 },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, gap: 6, backgroundColor: colors.bg },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 16, fontWeight: '600' },
  total: { fontSize: 15, fontWeight: '700', color: colors.navy },
  track: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', backgroundColor: colors.soft },
  items: { gap: 2, marginTop: 2 },
  empty: { fontSize: 16, color: colors.muted, textAlign: 'center', marginTop: 24 },
}));
