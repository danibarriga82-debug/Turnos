import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../../ui';
import { api, type Comparison } from '../../../api';
import { Dropdown } from '../../../Dropdown';
import { Screen } from '../../../Screen';
import { styles } from '../../../styles';
import { colors, themed, tone } from '../../../theme';
import { useLoad } from '../../../useLoad';

const APPROVED = '#2e7d32';
const PENDING = '#f2b705';
const approved = (n: number) => `${n} ${n === 1 ? 'aprobado' : 'aprobados'}`;
const pending = (n: number) => `${n} ${n === 1 ? 'pendiente' : 'pendientes'}`;

type Person = Comparison['people'][number];
type View_ = 'permisos' | 'reparto';

/**
 * Comparativa entre empleados (R11b, R11c), para quien administra el grupo.
 * «Permisos»: los días de cada permiso (en el cuadrante) y los pedidos aún sin
 * aprobar. «Reparto justo»: los días librados de cada tipo, para ver si a
 * alguien le está tocando trabajar más noches, fines de semana o festivos.
 */
export default function CompareScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [view, setView] = useState<View_>('permisos');
  const { data, error } = useLoad(() => api.compare(groupId, year), [groupId, year]);

  if (!data && !error) return <View style={styles.center}><ActivityIndicator /></View>;
  const years = [...new Set([new Date().getFullYear(), year, ...(data?.years ?? [])])].sort((a, b) => b - a);

  return (
    <Screen>
      {error && <Text style={styles.error}>{error}</Text>}
      <View style={local.tabs}>
        {([['permisos', 'Permisos'], ['reparto', 'Reparto justo']] as const).map(([key, text]) => (
          <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: view === key }}
            style={[local.tab, view === key && local.tabOn]} onPress={() => setView(key)}>
            <Text style={[local.tabText, view === key && local.tabTextOn]}>{text}</Text>
          </Pressable>
        ))}
      </View>
      {data && (view === 'permisos'
        ? <Permissions data={data} year={year} years={years} setYear={setYear} />
        : <Fairness data={data} year={year} years={years} setYear={setYear} />)}
    </Screen>
  );
}

function YearPicker({ year, years, setYear }: { year: number; years: number[]; setYear: (y: number) => void }) {
  return <Dropdown label="Año" value={year} options={years.map((y) => ({ value: y, text: String(y) }))} onChange={setYear} />;
}

/** El nombre, y si es un empleado ficticio. */
function Name({ person, style, lines = 1 }: { person: Person; style: object; lines?: number }) {
  return (
    <Text style={style} numberOfLines={lines}>
      {person.name}{person.placeholder && <Text style={local.fake}> · ficticio</Text>}
    </Text>
  );
}

function Permissions({ data, year, years, setYear }: { data: Comparison; year: number; years: number[]; setYear: (y: number) => void }) {
  const [typeId, setTypeId] = useState<string | undefined>(undefined);
  // Los días de cada uno: de un permiso, o de todos sumados.
  const people = data.people.map((p) => {
    const items = p.items.filter((i) => !typeId || i.shiftTypeId === typeId);
    return { ...p, items, approved: items.reduce((n, i) => n + i.approved, 0), pending: items.reduce((n, i) => n + i.pending, 0) };
  }).sort((a, b) => b.approved + b.pending - (a.approved + a.pending) || a.name.localeCompare(b.name));
  const max = Math.max(1, ...people.map((p) => p.approved + p.pending));
  const typeName = (id: string) => data.types.find((t) => t.id === id)?.name ?? '';

  return (
    <>
      <Text style={styles.hint}>Días de cada permiso en el cuadrante (aprobados o puestos a mano) y los pedidos que aún no se han aprobado.</Text>
      <View style={local.filters}>
        <View style={{ flex: 1 }}><YearPicker year={year} years={years} setYear={setYear} /></View>
        <View style={{ flex: 2 }}>
          <Dropdown label="Permiso" value={typeId}
            options={[{ value: undefined, text: 'Todos los permisos' }, ...data.types.map((t) => ({ value: t.id as string | undefined, text: t.name }))]}
            onChange={setTypeId} />
        </View>
      </View>
      <View style={local.legend}>
        <View style={[local.dot, { backgroundColor: APPROVED }]} /><Text style={local.legendText}>Aprobados</Text>
        <View style={[local.dot, { backgroundColor: PENDING }]} /><Text style={local.legendText}>Pendientes de aprobar</Text>
      </View>
      {people.length === 0 && <Text style={local.empty}>No hay empleados en el grupo.</Text>}
      {people.map((p) => (
        <View key={p.key} style={local.card}>
          <View style={local.head}>
            <Name person={p} style={local.name} />
            <Text style={local.total}>{p.approved + p.pending} {p.approved + p.pending === 1 ? 'día' : 'días'}</Text>
          </View>
          <View style={local.track}>
            {p.approved > 0 && <View style={{ width: `${(p.approved / max) * 100}%`, backgroundColor: APPROVED }} />}
            {p.pending > 0 && <View style={{ width: `${(p.pending / max) * 100}%`, backgroundColor: PENDING }} />}
          </View>
          <Text style={styles.hint}>
            <Text style={{ color: tone(APPROVED), fontWeight: '600' }}>{approved(p.approved)}</Text>
            {!p.placeholder && <>{'  ·  '}<Text style={{ color: tone('#9a6b00'), fontWeight: '600' }}>{pending(p.pending)}</Text></>}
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
    </>
  );
}

const COLUMNS = [
  { key: 'night', short: 'Noches', long: 'Noches' },
  { key: 'weekendNight', short: 'Noches finde', long: 'Noches de fin de semana o festivo' },
  { key: 'weekend', short: 'Findes y fest.', long: 'Fines de semana y festivos' },
  { key: 'other', short: 'Otros', long: 'Otros días' },
] as const;
type Column = (typeof COLUMNS)[number]['key'];

function Fairness({ data, year, years, setYear }: { data: Comparison; year: number; years: number[]; setYear: (y: number) => void }) {
  const [sortBy, setSortBy] = useState<Column>('weekend');
  const people = [...data.people].sort((a, b) => b.daysOff[sortBy] - a.daysOff[sortBy] || a.name.localeCompare(b.name));
  const avg = (key: Column) => (people.length ? people.reduce((n, p) => n + p.daysOff[key], 0) / people.length : 0);
  // Muy por debajo de la media: le está tocando trabajar más esos días.
  const below = (p: Person, key: Column) => people.length > 1 && avg(key) - p.daysOff[key] >= 2;

  return (
    <>
      <Text style={styles.hint}>
        Días librados de cada tipo en el año, con la misma cuenta que el histórico de cada uno: «Libre», el saliente de noche y la baja médica no cuentan.
        En naranja, quien está 2 días o más por debajo de la media: le está tocando trabajar más esos días. Toca una columna para ordenar.
      </Text>
      <YearPicker year={year} years={years} setYear={setYear} />
      {people.length === 0 && <Text style={local.empty}>No hay empleados en el grupo.</Text>}
      {people.length > 0 && (
        <View style={local.table}>
          <View style={[local.row, local.headRow]}>
            <Text style={[local.nameCell, local.headText]}>Empleado</Text>
            {COLUMNS.map((c) => (
              <Pressable key={c.key} style={local.numCell} accessibilityRole="button" accessibilityLabel={`Ordenar por ${c.long}`}
                onPress={() => setSortBy(c.key)}>
                <Text style={[local.headText, local.center, sortBy === c.key && local.sorted]}>{c.short}{sortBy === c.key ? ' ▾' : ''}</Text>
              </Pressable>
            ))}
          </View>
          {people.map((p) => (
            <View key={p.key} style={local.row}>
              <Name person={p} style={local.nameCell} lines={2} />
              {COLUMNS.map((c) => (
                <Text key={c.key} style={[local.numCell, local.center, local.num, below(p, c.key) && local.low]}>{p.daysOff[c.key]}</Text>
              ))}
            </View>
          ))}
          <View style={[local.row, local.avgRow]}>
            <Text style={[local.nameCell, local.headText]}>Media</Text>
            {COLUMNS.map((c) => (
              <Text key={c.key} style={[local.numCell, local.center, local.headText]}>{avg(c.key).toLocaleString('es-ES', { maximumFractionDigits: 1 })}</Text>
            ))}
          </View>
        </View>
      )}
    </>
  );
}

const local = themed(() => StyleSheet.create({
  tabs: { flexDirection: 'row', backgroundColor: colors.soft, borderRadius: 10, padding: 4 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  tabOn: { backgroundColor: colors.bg },
  tabText: { fontSize: 15, color: colors.muted },
  tabTextOn: { color: colors.navy, fontWeight: '700' },
  filters: { flexDirection: 'row', gap: 10 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  dot: { width: 12, height: 12, borderRadius: 3 },
  legendText: { fontSize: 13, color: colors.muted, marginRight: 10 },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, gap: 6, backgroundColor: colors.bg },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 16, fontWeight: '600' },
  fake: { fontSize: 13, fontWeight: '400', color: colors.muted },
  total: { fontSize: 15, fontWeight: '700', color: colors.navy },
  track: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', backgroundColor: colors.soft },
  items: { gap: 2, marginTop: 2 },
  empty: { fontSize: 16, color: colors.muted, textAlign: 'center', marginTop: 24 },
  table: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 8, borderTopWidth: 1, borderTopColor: colors.border },
  headRow: { borderTopWidth: 0, backgroundColor: colors.soft },
  avgRow: { backgroundColor: colors.soft },
  nameCell: { flex: 1, fontSize: 14 },
  numCell: { width: 50 },
  center: { textAlign: 'center' },
  headText: { fontSize: 12, fontWeight: '600', color: colors.muted },
  sorted: { color: colors.blue },
  num: { fontSize: 16, fontWeight: '600' },
  low: { color: tone('#c25e00') },
}));
