import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../../../../ui';
import { showAlert } from '../../../../alert';
import { api, errorMessage, type ShiftRequest } from '../../../../api';
import { AllocationCard } from '../../../../AllocationCard';
import { RulesInfo } from '../../../../RulesInfo';
import { RequestSummary, STATUS, requestDays } from '../../../../requests';
import { Screen } from '../../../../Screen';
import { styles } from '../../../../styles';
import { useLoad } from '../../../../useLoad';
import { themed, tone } from '../../../../theme';

/**
 * Solicitudes del grupo (R1, R2): pedir, las mías y, para quien aprueba, las
 * pendientes de los demás. El administrador también delega aquí la aprobación.
 */
export default function RequestsScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const { data, error, setError, reload } = useLoad(async () => {
    const [overview, types] = await Promise.all([api.requests(groupId), api.shiftTypes(groupId)]);
    return { overview, types };
  }, [groupId]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  if (!data && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  const typeOf = (r: ShiftRequest) => data?.types.find((t) => t.id === r.shiftTypeId);
  const nameOfType = (id: string) => data?.types.find((t) => t.id === id)?.name ?? '';
  const nameOf = (r: ShiftRequest) => typeOf(r)?.name ?? 'esto';

  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await action();
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  function resolve(r: ShiftRequest, approve: boolean) {
    const note = notes[r.id]?.trim();
    showAlert(
      approve ? `¿Aprobar la solicitud de ${r.userName}?` : `¿Rechazar la solicitud de ${r.userName}?`,
      `${nameOf(r)}. ${requestDays(r)}.${approve ? '\n\nSu cuadrante cambiará esos días.' : ''}`,
      [{ text: 'Cancelar', style: 'cancel' },
        { text: approve ? 'Aprobar' : 'Rechazar', style: approve ? 'default' : 'destructive',
          onPress: () => void run(r.id, () => api.resolveRequest(groupId, r.id, approve, note)) }],
    );
  }

  function cancel(r: ShiftRequest) {
    showAlert('¿Anular esta solicitud?', `${nameOf(r)}. ${requestDays(r)}.`, [
      { text: 'No', style: 'cancel' },
      { text: 'Anular', style: 'destructive', onPress: () => void run(r.id, () => api.cancelRequest(groupId, r.id)) },
    ]);
  }

  const overview = data?.overview;

  return (
    <Screen>
      {error && <Text style={styles.error}>{error}</Text>}
      {overview && (
        <>
          {overview.settings && (
            <Pressable style={local.rules} accessibilityRole="button"
              onPress={() => router.push({ pathname: '/group/[groupId]/solicitudes/normas', params: { groupId } })}>
              <Text style={local.rulesText}>⚙  Normas para librar</Text>
              <Text style={[styles.hint, local.rulesHint]} numberOfLines={2}>
                {overview.settings.dailyLimit ? `Pueden librar ${overview.settings.dailyLimit} a la vez` : 'Sin límite de personas libres'}  ›
              </Text>
            </Pressable>
          )}
          {overview.rules && <RulesInfo rules={overview.rules} />}
          {overview.canRequest && (
            <Pressable style={styles.button} onPress={() => router.push({ pathname: '/group/[groupId]/solicitudes/nueva', params: { groupId } })}>
              <Text style={styles.buttonText}>Pedir días libres</Text>
            </Pressable>
          )}

          {overview.canApprove && (
            <>
              <Text style={styles.section}>Pendientes de aprobar</Text>
              {overview.pending.length === 0 && <Text style={styles.hint}>No hay solicitudes pendientes.</Text>}
              {overview.pending.map((r) => (
                <RequestSummary key={r.id} request={r} type={typeOf(r)} showName>
                  {r.fullDays?.map((d) => (
                    <AllocationCard key={d.day} load={d} requestId={r.id} userName={r.userName} typeName={nameOfType} />
                  ))}
                  <TextInput style={styles.input} placeholder="Comentario para la persona (opcional)" maxLength={200}
                    value={notes[r.id] ?? ''} onChangeText={(text) => setNotes({ ...notes, [r.id]: text })} />
                  {busy === r.id ? <ActivityIndicator /> : (
                    <View style={styles.actions}>
                      <Pressable style={[styles.button, styles.flex, local.approve]} onPress={() => resolve(r, true)}>
                        <Text style={styles.buttonText}>Aprobar</Text>
                      </Pressable>
                      <Pressable style={[styles.buttonSecondary, styles.flex, local.reject]} onPress={() => resolve(r, false)}>
                        <Text style={[styles.buttonSecondaryText, styles.danger]}>Rechazar</Text>
                      </Pressable>
                    </View>
                  )}
                </RequestSummary>
              ))}
            </>
          )}

          {(overview.canRequest || overview.mine.length > 0) && (
            <>
              <Text style={styles.section}>Mis solicitudes</Text>
              {overview.mine.length === 0 && <Text style={styles.hint}>Todavía no has pedido nada.</Text>}
              {overview.mine.map((r) => (
                <RequestSummary key={r.id} request={r} type={typeOf(r)} showName={false}>
                  {r.status === 'pending' && (busy === r.id ? <ActivityIndicator /> : (
                    <Pressable onPress={() => cancel(r)}>
                      <Text style={[styles.link, styles.danger, local.left]}>Anular la solicitud</Text>
                    </Pressable>
                  ))}
                </RequestSummary>
              ))}
            </>
          )}

          {overview.board.length > 0 && (
            <>
              <Text style={styles.section}>Días libres pedidos por los compañeros</Text>
              {overview.board.map((e) => {
                const type = data?.types.find((t) => t.id === e.shiftTypeId);
                return (
                  <View key={e.id} style={local.boardRow}>
                    <View style={styles.flex}>
                      <Text style={styles.rowTitle}>{e.userName}</Text>
                      <Text style={styles.hint}>{type ? `${type.name} · ` : ''}{requestDays(e)}</Text>
                    </View>
                    <Text style={[local.badge, { color: tone(STATUS[e.status].color), backgroundColor: tone(STATUS[e.status].background) }]}>
                      {STATUS[e.status].label}
                    </Text>
                  </View>
                );
              })}
            </>
          )}

          {overview.canApprove && overview.recent.length > 0 && (
            <>
              <Text style={styles.section}>Últimas resueltas</Text>
              {overview.recent.map((r) => <RequestSummary key={r.id} request={r} type={typeOf(r)} showName />)}
            </>
          )}

          {!overview.canRequest && !overview.canApprove && (
            <Text style={styles.hint}>En este grupo solo puedes consultar el cuadrante: no puedes hacer solicitudes.</Text>
          )}
        </>
      )}
    </Screen>
  );
}

const local = themed(() => StyleSheet.create({
  approve: { backgroundColor: tone('#1b7f3b') },
  reject: { borderColor: tone('#c62828') },
  left: { textAlign: 'left', marginTop: 0 },
  rules: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 12, borderRadius: 12,
    borderWidth: 1, borderColor: tone('#dde5f3'), backgroundColor: tone('#f4f7fb') },
  rulesText: { fontSize: 15, fontWeight: '700', color: tone('#0a1a4f') },
  rulesHint: { flexShrink: 1, textAlign: 'right' },
  boardRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: tone('#eef1f5') },
  badge: { fontSize: 12, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
}));
