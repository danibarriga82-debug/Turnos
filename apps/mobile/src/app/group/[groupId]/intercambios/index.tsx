import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text, TextInput } from '../../../../ui';
import { showAlert } from '../../../../alert';
import { api, errorMessage, type ShiftSwap } from '../../../../api';
import { Screen } from '../../../../Screen';
import { styles } from '../../../../styles';
import { SwapCard } from '../../../../swaps';
import { useLoad } from '../../../../useLoad';
import { themed, tone } from '../../../../theme';

/**
 * Intercambio de turnos (R10): proponer, contestar los que te proponen y, para
 * quien aprueba, dar el visto bueno. El administrador lo activa aquí.
 */
export default function SwapsScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const { data, error, setError, reload } = useLoad(async () => {
    const [swaps, types, me] = await Promise.all([api.swaps(groupId), api.shiftTypes(groupId), api.me()]);
    return { swaps, types, meId: me.id };
  }, [groupId]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  if (!data && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    let failure: string | null = null;
    try {
      await action();
    } catch (e) {
      failure = errorMessage(e);
    }
    await reload();
    if (failure) setError(failure); // reload limpia el error: se vuelve a poner
    setBusy(null);
  }

  const swaps = data?.swaps;
  const typeName = (id: string | null) => (id ? data?.types.find((t) => t.id === id)?.name ?? 'Turno retirado' : null);
  const card = (s: ShiftSwap, children?: React.ReactNode) => (
    <SwapCard key={s.id} swap={s} meId={data?.meId ?? ''} typeName={typeName}>{busy === s.id ? <ActivityIndicator /> : children}</SwapCard>
  );

  function confirm(s: ShiftSwap, title: string, message: string, label: string, destructive: boolean, action: () => Promise<unknown>) {
    showAlert(title, message, [
      { text: 'Volver', style: 'cancel' },
      { text: label, style: destructive ? 'destructive' : 'default', onPress: () => void run(s.id, action) },
    ]);
  }

  /** Los dos botones de una tarjeta: verde y rojo. */
  const choice = (yes: string, onYes: () => void, no: string, onNo: () => void) => (
    <View style={styles.actions}>
      <Pressable style={[styles.button, styles.flex, local.yes]} onPress={onYes}><Text style={styles.buttonText}>{yes}</Text></Pressable>
      <Pressable style={[styles.buttonSecondary, styles.flex, local.no]} onPress={onNo}>
        <Text style={[styles.buttonSecondaryText, styles.danger]}>{no}</Text>
      </Pressable>
    </View>
  );

  const isOpen = (s: ShiftSwap) => s.status === 'proposed' || s.status === 'accepted';
  const toAnswer = swaps?.mine.filter((s) => s.partnerId === data?.meId && s.status === 'proposed') ?? [];
  const open = swaps?.mine.filter((s) => isOpen(s) && !toAnswer.includes(s)) ?? [];
  const closed = swaps?.mine.filter((s) => !isOpen(s)) ?? [];

  return (
    <Screen>
      {error && <Text style={styles.error}>{error}</Text>}
      {swaps && (
        <>
          {!swaps.enabled && !swaps.canConfigure && <Text style={styles.hint}>En este grupo no se pueden intercambiar turnos.</Text>}
          {swaps.canPropose && (
            <Pressable style={styles.button} onPress={() => router.push({ pathname: '/group/[groupId]/intercambios/nuevo', params: { groupId } })}>
              <Text style={styles.buttonText}>Proponer un intercambio</Text>
            </Pressable>
          )}

          {toAnswer.length > 0 && <Text style={styles.section}>Te proponen</Text>}
          {toAnswer.map((s) => card(s, choice(
            'Aceptar', () => confirm(s, '¿Aceptar el intercambio?',
              swaps.needsApproval ? 'Después tiene que aprobarlo un administrador.' : 'El cuadrante cambiará ahora mismo.',
              'Aceptar', false, () => api.swapAction(groupId, s.id, 'accept')),
            'No aceptar', () => confirm(s, '¿No aceptar el intercambio?', 'El cuadrante se queda como está.',
              'No aceptar', true, () => api.swapAction(groupId, s.id, 'decline')),
          )))}

          {swaps.canApprove && (swaps.enabled || swaps.pending.length > 0) && (
            <>
              <Text style={styles.section}>Pendientes de aprobar</Text>
              {swaps.pending.length === 0 && <Text style={styles.hint}>No hay intercambios pendientes.</Text>}
            </>
          )}
          {swaps.pending.map((s) => card(s, (
            <>
              <TextInput style={styles.input} placeholder="Comentario para los dos (opcional)" maxLength={200}
                value={notes[s.id] ?? ''} onChangeText={(text) => setNotes({ ...notes, [s.id]: text })} />
              {choice(
                'Aprobar', () => confirm(s, '¿Aprobar el intercambio?', 'El cuadrante de los dos cambiará.',
                  'Aprobar', false, () => api.swapAction(groupId, s.id, 'approve', notes[s.id]?.trim())),
                'Rechazar', () => confirm(s, '¿Rechazar el intercambio?', 'El cuadrante se queda como está.',
                  'Rechazar', true, () => api.swapAction(groupId, s.id, 'reject', notes[s.id]?.trim())),
              )}
            </>
          )))}

          {open.length > 0 && <Text style={styles.section}>Los míos, sin terminar</Text>}
          {open.map((s) => card(s, s.requesterId === data?.meId ? (
            <Pressable onPress={() => confirm(s, '¿Retirar la propuesta?', 'El cuadrante se queda como está.', 'Retirar', true,
              () => api.swapAction(groupId, s.id, 'cancel'))}>
              <Text style={[styles.link, styles.danger, local.left]}>Retirar la propuesta</Text>
            </Pressable>
          ) : (
            <Pressable onPress={() => confirm(s, '¿Echarte atrás?', 'El cuadrante se queda como está.', 'Echarme atrás', true,
              () => api.swapAction(groupId, s.id, 'decline'))}>
              <Text style={[styles.link, styles.danger, local.left]}>Echarme atrás</Text>
            </Pressable>
          )))}

          {closed.length > 0 && <Text style={styles.section}>Los míos, terminados</Text>}
          {closed.map((s) => card(s))}

          {swaps.recent.length > 0 && <Text style={styles.section}>Últimos del grupo</Text>}
          {swaps.recent.map((s) => card(s))}

          {swaps.canConfigure && (
            <>
              <Text style={styles.section}>Ajustes</Text>
              <View style={styles.actions}>
                <Text style={[styles.rowTitle, styles.flex]}>Permitir intercambios de turno</Text>
                <Switch accessibilityLabel="Permitir intercambios de turno" value={swaps.enabled} disabled={busy === 'settings'}
                  onValueChange={(enabled) => void run('settings', () => api.setSwapSettings(groupId, { enabled, needsApproval: swaps.needsApproval }))} />
              </View>
              <Text style={styles.hint}>Los trabajadores podrán cambiar un turno por otro o un día por otro con un compañero.</Text>
              {swaps.enabled && !swaps.rosterVisible && (
                <Text style={styles.error}>El cuadrante del grupo está oculto para los trabajadores: mientras lo esté, no pueden proponer intercambios.</Text>
              )}
              {swaps.enabled && (
                <>
                  <View style={styles.actions}>
                    <Text style={[styles.rowTitle, styles.flex]}>Un administrador tiene que aprobarlos</Text>
                    <Switch accessibilityLabel="Un administrador tiene que aprobarlos" value={swaps.needsApproval} disabled={busy === 'settings'}
                      onValueChange={(needsApproval) => void run('settings', () => api.setSwapSettings(groupId, { enabled: true, needsApproval }))} />
                  </View>
                  <Text style={styles.hint}>
                    Si lo apagas, el cuadrante cambia en cuanto el compañero acepta. Los que ya esperan tu aprobación siguen esperándola.
                  </Text>
                </>
              )}
            </>
          )}
        </>
      )}
    </Screen>
  );
}

const local = themed(() => StyleSheet.create({
  yes: { backgroundColor: tone('#1b7f3b') },
  no: { borderColor: tone('#c62828') },
  left: { textAlign: 'left', marginTop: 0 },
}));
