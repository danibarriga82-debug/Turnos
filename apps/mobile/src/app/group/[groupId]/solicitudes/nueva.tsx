import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../../../../ui';
import { showAlert } from '../../../../alert';
import { api, errorMessage, type ShiftType } from '../../../../api';
import { fromSpanishDate, toSpanishDate, todayKey } from '../../../../calendar';
import { balanceText, requestDays } from '../../../../requests';
import { Screen } from '../../../../Screen';
import { ShiftChip } from '../../../../ShiftChip';
import { styles } from '../../../../styles';
import { useLoad } from '../../../../useLoad';
import { themed, tone } from '../../../../theme';

/** Pedir un turno o una ausencia (R1): solo lo que el administrador permite pedir. */
export default function NewRequestScreen() {
  // `day`: venir desde un día del cuadrante, con la fecha ya puesta.
  const { groupId, day } = useLocalSearchParams<{ groupId: string; day?: string }>();
  const router = useRouter();
  const { data, error, setError } = useLoad(async () => {
    const [all, balances, group] = await Promise.all([api.shiftTypes(groupId), api.balances(groupId, new Date().getFullYear()), api.group(groupId)]);
    return { types: all.filter((t) => t.requestable && !t.archived), mine: balances.people[0]?.items ?? [], canConfigure: group.permissions.configure };
  }, [groupId]);
  const types = data?.types;
  const [chosen, setChosen] = useState<ShiftType | null>(null);
  const [from, setFrom] = useState(() => (day && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day) ? toSpanishDate(day) : ''));
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // Saldo de lo elegido este año (R3), si lleva.
  const balance = chosen ? data?.mine.find((b) => b.shiftTypeId === chosen.id) : undefined;

  async function send() {
    if (!chosen) return setError('Elige qué quieres pedir');
    const start = fromSpanishDate(from);
    if (!start) return setError('Escribe el primer día así: 15/05/2027');
    const end = to.trim() ? fromSpanishDate(to) : start;
    if (!end) return setError('Escribe el último día así: 20/05/2027, o déjalo vacío si es un solo día');
    if (end < start) return setError('El último día no puede ser anterior al primero');
    if (start < todayKey()) return setError('No se pueden pedir días que ya han pasado');
    setBusy(true);
    setError(null);
    try {
      const created = await api.createRequest(groupId, { shiftTypeId: chosen.id, from: start, to: end, note: note.trim() || undefined });
      const over = created.balance && created.balance.remaining < 0
        ? `\n\nOjo: supera tu saldo. ${balanceText(created.balance, true)}.` : '';
      showAlert('Solicitud enviada', `${chosen.name}. ${requestDays({ from: start, to: end })}.${over}\n\nUn administrador la revisará.`,
        [{ text: 'Vale', onPress: () => router.back() }]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!types && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  const absences = types?.filter((t) => t.kind === 'absence') ?? [];
  const option = (t: ShiftType) => (
    <Pressable key={t.id} style={[local.option, chosen?.id === t.id && local.optionOn]} onPress={() => setChosen(t)}>
      <ShiftChip type={t} />
      <Text style={[styles.rowTitle, styles.flex]}>{t.name}</Text>
      {chosen?.id === t.id && <Text style={local.check}>✓</Text>}
    </Pressable>
  );

  return (
    <Screen>
      {types && types.length === 0 && (
        <Text style={styles.hint}>
          En este grupo todavía no se puede pedir nada. El administrador elige por qué motivos se pueden pedir días libres.
        </Text>
      )}
      {types && types.length === 0 && data?.canConfigure && (
        <>
          <Text style={styles.hint}>
            Como administrador, entra en «Turnos y ausencias», toca un permiso (por ejemplo, Vacaciones) y activa «Los trabajadores lo pueden pedir».
          </Text>
          <Pressable style={styles.button} onPress={() => router.push({ pathname: '/group/[groupId]/turnos', params: { groupId } })}>
            <Text style={styles.buttonText}>Ir a «Turnos y ausencias»</Text>
          </Pressable>
        </>
      )}
      {absences.length > 0 && (
        <>
          <Text style={styles.section}>Motivo</Text>
          {absences.map(option)}
        </>
      )}

      {types && types.length > 0 && (
        <>
          {balance && <Text style={[local.balance, balance.remaining < 0 && styles.danger]}>{chosen?.name}: {balanceText(balance, true)}.</Text>}
          <Text style={styles.section}>¿Qué días?</Text>
          <View style={styles.actions}>
            <TextInput style={[styles.input, styles.flex]} value={from} onChangeText={setFrom} placeholder="Desde (DD/MM/AAAA)"
              keyboardType="numbers-and-punctuation" maxLength={10} />
            <TextInput style={[styles.input, styles.flex]} value={to} onChangeText={setTo} placeholder="Hasta (opcional)"
              keyboardType="numbers-and-punctuation" maxLength={10} />
          </View>
          <Text style={styles.hint}>Si es un solo día, deja «Hasta» vacío.</Text>
          <TextInput style={styles.input} value={note} onChangeText={setNote} placeholder="Comentario (opcional)" maxLength={200} />

          {error && <Text style={styles.error}>{error}</Text>}
          <Pressable style={styles.button} onPress={send} disabled={busy || !chosen || !from.trim()}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Enviar la solicitud</Text>}
          </Pressable>
        </>
      )}
      {(!types || types.length === 0) && error && <Text style={styles.error}>{error}</Text>}
    </Screen>
  );
}

const local = themed(() => StyleSheet.create({
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderWidth: 1, borderColor: tone('#dde5f3'), borderRadius: 10 },
  optionOn: { borderColor: tone('#1a5cf6'), backgroundColor: tone('#e8effe') },
  check: { color: tone('#1a5cf6'), fontSize: 18, fontWeight: '700' },
  balance: { fontSize: 14, color: tone('#1b4f9c'), marginTop: 8 },
}));
