import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../../ui';
import { api, errorMessage, type HistoryFilter, type HistoryPage } from '../../../api';
import { Dropdown } from '../../../Dropdown';
import { RequestSummary } from '../../../requests';
import { Screen } from '../../../Screen';
import { styles } from '../../../styles';
import { SwapCard } from '../../../swaps';
import { useLoad } from '../../../useLoad';
import { themed, tone } from '../../../theme';

const STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;
const STATUS_LABEL = { pending: 'Pendientes', approved: 'Aprobadas', rejected: 'Rechazadas', cancelled: 'Anuladas' };

/**
 * Histórico (R11): todas las solicitudes e intercambios. Cada trabajador ve
 * los suyos y quien aprueba, los de todo el grupo.
 */
export default function HistoryScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const [filter, setFilter] = useState<HistoryFilter>({});
  const [page, setPage] = useState<HistoryPage | null>(null);
  const [busy, setBusy] = useState(false);
  // Para descartar respuestas de un filtro que ya no es el elegido.
  const latest = useRef(0);

  const { data, error, setError } = useLoad(async () => {
    const [types, me] = await Promise.all([api.shiftTypes(groupId), api.me()]);
    await load(filter);
    return { types, meId: me.id };
  }, [groupId]);

  /** Carga desde el principio o, con `more`, añade las siguientes. */
  async function load(next: HistoryFilter, more = false) {
    const turn = ++latest.current;
    const before = more ? page?.entries ?? [] : [];
    setFilter(next);
    setBusy(true);
    try {
      const result = await api.history(groupId, next, before.length);
      if (turn !== latest.current) return;
      setPage({ ...result, entries: [...before, ...result.entries] });
      setError(null);
    } catch (e) {
      if (turn === latest.current) setError(errorMessage(e));
    } finally {
      if (turn === latest.current) setBusy(false);
    }
  }

  if ((!data || !page) && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  function chips<K extends keyof HistoryFilter>(key: K, label: string, options: { value: HistoryFilter[K]; text: string }[]) {
    return (
      <View style={local.filter}>
        <Text style={styles.hint}>{label}</Text>
        <View style={local.chips}>
          {[{ value: undefined, text: 'Todos' }, ...options].map((o) => {
            const on = filter[key] === o.value;
            return (
              <Pressable key={o.text + String(o.value)} accessibilityRole="button" accessibilityState={{ selected: on }}
                style={[local.chip, on && local.chipOn]} onPress={() => void load({ ...filter, [key]: o.value })}>
                <Text style={[local.chipText, on && local.chipTextOn]}>{o.text}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  }

  const filtered = filter.userId !== undefined || filter.year !== undefined || filter.status !== undefined;
  return (
    <Screen>
      {error && <Text style={styles.error}>{error}</Text>}
      {data && page && (
        <>
          <Text style={styles.hint}>
            {page.canSeeAll ? 'Solicitudes de días libres e intercambios de turno de todo el grupo.' : 'Tus solicitudes de días libres y tus intercambios de turno.'}
          </Text>
          {page.canCompare && (
            <Pressable style={styles.buttonSecondary}
              onPress={() => router.push({ pathname: '/group/[groupId]/comparativa', params: { groupId } })}>
              <Text style={styles.buttonSecondaryText}>Comparar empleados</Text>
            </Pressable>
          )}
          {page.canSeeAll && page.people.length > 0 && (
            <Dropdown label="Empleado" value={filter.userId}
              options={[{ value: undefined, text: 'Todos los empleados' }, ...page.people.map((p) => ({ value: p.id as string | undefined, text: p.name }))]}
              onChange={(userId) => void load({ ...filter, userId })} />
          )}
          {page.years.length > 1 && chips('year', 'Año', page.years.map((y) => ({ value: y, text: String(y) })))}
          {(page.entries.length > 0 || filtered) && chips('status', 'Resultado', STATUSES.map((s) => ({ value: s, text: STATUS_LABEL[s] })))}

          {busy && <ActivityIndicator />}
          {!busy && page.entries.length === 0 && (
            <Text style={local.empty}>{filtered ? 'No hay nada con esos filtros.' : 'Todavía no hay nada en el histórico.'}</Text>
          )}
          {page.entries.map((e) => (e.kind === 'request' ? (
            <RequestSummary key={e.request.id} request={e.request} showName={page.canSeeAll}
              type={data.types.find((t) => t.id === e.request.shiftTypeId)} typeName={page.typeNames[e.request.shiftTypeId]} />
          ) : (
            <SwapCard key={e.swap.id} swap={e.swap} meId={data.meId}
              typeName={(id) => (id ? page.typeNames[id] ?? 'Turno retirado' : null)} />
          )))}
          {page.hasMore && !busy && (
            <Pressable style={styles.buttonSecondary} onPress={() => void load(filter, true)}>
              <Text style={styles.buttonSecondaryText}>Ver más</Text>
            </Pressable>
          )}
        </>
      )}
    </Screen>
  );
}

const local = themed(() => StyleSheet.create({
  filter: { gap: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: tone('#ccd3db'), borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  chipOn: { backgroundColor: tone('#1a5cf6'), borderColor: tone('#1a5cf6') },
  chipText: { fontSize: 14, color: tone('#333') },
  chipTextOn: { color: '#fff', fontWeight: '600' },
  empty: { fontSize: 16, color: tone('#555'), textAlign: 'center', marginTop: 24 },
}));
