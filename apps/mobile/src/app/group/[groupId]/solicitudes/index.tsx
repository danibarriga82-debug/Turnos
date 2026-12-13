import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text, TextInput } from '../../../../ui';
import { showAlert } from '../../../../alert';
import { api, errorMessage, type DayKind, type Member, type ShiftRequest } from '../../../../api';
import { toSpanishDate } from '../../../../calendar';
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
    const members: Member[] = overview.delegation ? await api.members(groupId) : [];
    return { overview, types, members };
  }, [groupId]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [limit, setLimit] = useState<string | null>(null);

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
  const delegation = overview?.delegation;
  const settings = overview?.settings;
  const limitText = limit ?? (settings?.dailyLimit ? String(settings.dailyLimit) : '');

  function saveLimit() {
    if (!settings) return;
    const n = limitText.trim() === '' ? null : Number(limitText.trim());
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 999)) return setError('El límite es un número de personas (1 o más), o vacío para no tener límite');
    void run('settings', async () => {
      await api.setRequestSettings(groupId, { ...settings, dailyLimit: n });
      setLimit(null);
    });
  }

  return (
    <Screen>
      {error && <Text style={styles.error}>{error}</Text>}
      {overview && (
        <>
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
                  {r.fullDays && r.fullDays.length > 0 && (
                    <Text style={local.full}>
                      ⚠ Supera el límite de {r.fullDays[0]!.limit} {r.fullDays[0]!.limit === 1 ? 'persona libre' : 'personas libres'} al día:{' '}
                      {r.fullDays.map((d) => `${toSpanishDate(d.day).slice(0, 5)} (${d.approved} ya libran, ${d.pending} lo piden)`).join(', ')}.
                      Puedes aprobarla igualmente.
                    </Text>
                  )}
                  {r.fullDays?.filter((d) => d.ranking).map((d) => (
                    <View key={d.day} style={local.ranking}>
                      <Text style={local.rankingTitle}>Según las normas, el {toSpanishDate(d.day)}:</Text>
                      {d.ranking!.map((c, i) => (
                        <Text key={c.requestId} style={[local.rankingRow, c.requestId === r.id && local.rankingMe]}>
                          {i + 1}. {c.userName}{c.wins ? ' ✓ le toca' : c.tied ? ' (empate)' : ''} · {nameOfType(c.shiftTypeId)}
                          {c.daysOff === null ? '' : ` · ${KIND[c.kind](c.daysOff)}`}
                          {c.seniority === null ? '' : ` · antigüedad desde ${toSpanishDate(c.seniority)}`}
                        </Text>
                      ))}
                      {d.ranking!.some((c) => c.tied) && <Text style={local.rankingRow}>Hay empate: decides tú.</Text>}
                    </View>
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

          {settings && (
            <>
              <Pressable style={[styles.buttonSecondary, { marginTop: 16 }]}
                onPress={() => router.push({ pathname: '/group/[groupId]/solicitudes/normas', params: { groupId } })}>
                <Text style={styles.buttonSecondaryText}>Normas de reparto</Text>
              </Pressable>
              <Text style={styles.hint}>Para decidir a quién le toca librar cuando un día hay más solicitudes que plazas.</Text>
              <Text style={styles.section}>Límite de personas libres al día</Text>
              <View style={styles.actions}>
                <TextInput style={[styles.input, local.limit]} value={limitText} onChangeText={setLimit}
                  placeholder="Sin límite" keyboardType="number-pad" maxLength={3} />
                <Pressable style={[styles.button, styles.flex]} disabled={busy === 'settings'} onPress={saveLimit}>
                  {busy === 'settings' ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Guardar</Text>}
                </Pressable>
              </View>
              <Text style={styles.hint}>
                Cuántas personas pueden librar el mismo día. Si las solicitudes de un día lo superan, te avisamos en cada una, pero
                puedes aprobarlas igualmente. Las bajas médicas, los días libres y los salientes no cuentan. Déjalo vacío si no hay límite.
              </Text>
              <View style={[styles.actions, { marginTop: 16 }]}>
                <Text style={[styles.rowTitle, styles.flex]}>Los compañeros ven quién ha pedido días</Text>
                <Switch value={settings.visibleToMembers} disabled={busy === 'settings'}
                  onValueChange={(on) => void run('settings', () => api.setRequestSettings(groupId, { ...settings, visibleToMembers: on }))} />
              </View>
              <Text style={styles.hint}>
                Si está activado, todos los miembros ven qué días han pedido o tienen aprobados los demás. El motivo de una baja médica no se muestra.
              </Text>
            </>
          )}

          {overview.canApprove && overview.recent.length > 0 && (
            <>
              <Text style={styles.section}>Últimas resueltas</Text>
              {overview.recent.map((r) => <RequestSummary key={r.id} request={r} type={typeOf(r)} showName />)}
            </>
          )}

          {delegation && (
            <>
              <Text style={styles.section}>Delegar la aprobación</Text>
              <View style={styles.actions}>
                <Text style={[styles.rowTitle, styles.flex]}>Otra persona aprueba las solicitudes</Text>
                <Switch value={delegation.enabled} disabled={busy === 'delegation'}
                  onValueChange={(on) => {
                    if (on && !delegation.delegateId) return setError('Primero elige abajo quién aprobará las solicitudes');
                    void run('delegation', () => api.setDelegation(groupId, on, delegation.delegateId));
                  }} />
              </View>
              <Text style={styles.hint}>
                Para cuando no estés (vacaciones, baja...). Mientras esté activado, esa persona aprueba o rechaza las
                solicitudes del grupo, salvo las suyas. Los administradores pueden seguir haciéndolo.
              </Text>
              <Text style={[styles.rowTitle, local.pickTitle]}>¿Quién?</Text>
              {data.members.filter((m) => m.role !== 'admin').length === 0 && (
                <Text style={styles.hint}>Aún no hay trabajadores en el grupo.</Text>
              )}
              {data.members.filter((m) => m.role !== 'admin').map((m) => {
                const chosen = delegation.delegateId === m.id;
                return (
                  <Pressable key={m.id} style={[local.option, chosen && local.optionOn]} disabled={busy === 'delegation'}
                    onPress={() => void run('delegation', () => api.setDelegation(groupId, delegation.enabled, m.id))}>
                    <Text style={[styles.rowTitle, styles.flex]}>{m.name}</Text>
                    {chosen && <Text style={local.check}>✓</Text>}
                  </Pressable>
                );
              })}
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
  pickTitle: { fontWeight: '600', marginTop: 8 },
  option: { flexDirection: 'row', alignItems: 'center', padding: 12, borderWidth: 1, borderColor: tone('#dde5f3'), borderRadius: 10 },
  optionOn: { borderColor: tone('#1a5cf6'), backgroundColor: tone('#e8effe') },
  check: { color: tone('#1a5cf6'), fontSize: 18, fontWeight: '700' },
  full: { fontSize: 13, color: tone('#c62828'), fontWeight: '600' },
  boardRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: tone('#eef1f5') },
  badge: { fontSize: 12, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
  limit: { width: 110, textAlign: 'center' },
  ranking: { backgroundColor: tone('#f4f7fb'), borderRadius: 8, padding: 8, gap: 2 },
  rankingTitle: { fontSize: 13, fontWeight: '600', color: tone('#333') },
  rankingRow: { fontSize: 13, color: tone('#444') },
  rankingMe: { fontWeight: '700', color: tone('#111') },
}));

/** Cómo se explica cuántos días de ese tipo ha librado cada persona (R9). */
const KIND: Record<DayKind, (n: number) => string> = {
  weekend: (n) => `${n} ${n === 1 ? 'día de fin de semana o festivo librado' : 'días de fin de semana o festivos librados'}`,
  night: (n) => `${n} ${n === 1 ? 'noche librada' : 'noches libradas'}`,
  weekend_night: (n) => `${n} ${n === 1 ? 'noche de fin de semana librada' : 'noches de fin de semana libradas'}`,
  other: (n) => `${n} ${n === 1 ? 'día laborable librado' : 'días laborables librados'}`,
};
