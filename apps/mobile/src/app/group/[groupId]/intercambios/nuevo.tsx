import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../../../../ui';
import { showAlert } from '../../../../alert';
import { api, errorMessage, type ShiftType } from '../../../../api';
import { addDays, capitalize, dayTitle, todayKey } from '../../../../calendar';
import { Screen } from '../../../../Screen';
import { ShiftChip } from '../../../../ShiftChip';
import { styles } from '../../../../styles';
import { SwapPreview } from '../../../../swaps';
import { useLoad } from '../../../../useLoad';
import { themed, tone } from '../../../../theme';

/** Hasta cuándo se ofrecen turnos para cambiar. */
const DAYS_AHEAD = 60;

/** Proponer un intercambio (R10): con quién, qué turno doy y cuál hago a cambio. */
export default function NewSwapScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const { data, error, setError } = useLoad(async () => {
    const today = todayKey();
    const [swaps, roster, me] = await Promise.all([
      api.swaps(groupId), api.roster(groupId, today, addDays(today, DAYS_AHEAD)), api.me()]);
    const types = new Map(roster.types.map((t) => [t.id, t]));
    // Turno (no ausencia) de cada persona cada día.
    const shifts = new Map<string, ShiftType>();
    for (const a of roster.assignments) {
      const type = types.get(a.shiftTypeId);
      if (a.userId && type?.kind === 'shift') shifts.set(`${a.userId} ${a.day}`, type);
    }
    const days = [...new Set(roster.assignments.map((a) => a.day))].sort();
    return { swaps, shifts, days, meId: me.id };
  }, [groupId]);
  const [partnerId, setPartnerId] = useState<string | null>(null);
  const [dayA, setDayA] = useState<string | null>(null);
  const [dayB, setDayB] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  if (!data && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  const shiftOf = (userId: string, day: string) => data?.shifts.get(`${userId} ${day}`) ?? null;
  const partner = data?.swaps.partners.find((p) => p.id === partnerId);
  const meId = data?.meId ?? '';

  async function send() {
    if (!partner || !dayA || !dayB) return;
    setBusy(true);
    setError(null);
    try {
      await api.proposeSwap(groupId, { partnerId: partner.id, dayA, dayB, note: note.trim() || undefined });
      showAlert('Intercambio propuesto', `${partner.name} tiene que aceptarlo.`, [{ text: 'Vale', onPress: () => router.back() }]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  /** Lista de días con turno de una persona; una vez elegido, solo el elegido. */
  function dayPicker(userId: string, chosen: string | null, choose: (day: string | null) => void, otherId: string, otherLabel: string) {
    const days = (data?.days ?? []).filter((d) => shiftOf(userId, d));
    if (days.length === 0) return <Text style={styles.hint}>No hay turnos en los próximos {DAYS_AHEAD} días.</Text>;
    return (chosen ? [chosen] : days).map((d) => {
      const type = shiftOf(userId, d)!;
      const other = shiftOf(otherId, d);
      return (
        <Pressable key={d} accessibilityRole="button" style={[local.option, chosen === d && local.optionOn]} onPress={() => choose(chosen ? null : d)}>
          <ShiftChip type={type} />
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>{capitalize(dayTitle(d))}</Text>
            <Text style={styles.hint}>{type.name} · ese día {otherLabel} {other ? other.name : 'libre'}</Text>
          </View>
          {chosen === d && <Text style={local.change}>Cambiar</Text>}
        </Pressable>
      );
    });
  }

  return (
    <Screen>
      {data && !data.swaps.canPropose && <Text style={styles.hint}>Ahora mismo no puedes proponer intercambios en este grupo.</Text>}
      {data?.swaps.canPropose && (
        <>
          <Text style={styles.section}>1. ¿Con quién?</Text>
          {data.swaps.partners.length === 0 && <Text style={styles.hint}>No hay compañeros con quien cambiar.</Text>}
          {(partner ? [partner] : data.swaps.partners).map((p) => (
            <Pressable key={p.id} accessibilityRole="button" style={[local.option, partnerId === p.id && local.optionOn]}
              onPress={() => { setPartnerId(partner ? null : p.id); setDayB(null); }}>
              <Text style={[styles.rowTitle, styles.flex]}>{p.name}</Text>
              {partnerId === p.id && <Text style={local.change}>Cambiar</Text>}
            </Pressable>
          ))}

          {partner && (
            <>
              <Text style={styles.section}>2. ¿Qué turno tuyo le das?</Text>
              {dayPicker(meId, dayA, (d) => { setDayA(d); setDayB(null); }, partner.id, `${partner.name} tiene`)}
            </>
          )}
          {partner && dayA && (
            <>
              <Text style={styles.section}>3. ¿Qué turno suyo haces tú?</Text>
              {!dayB && <Text style={styles.hint}>Puede ser el del mismo día (un turno por otro) o el de otro día (un día por otro).</Text>}
              {dayPicker(partner.id, dayB, setDayB, meId, 'tú tienes')}
            </>
          )}
          {partner && dayA && dayB && (
            <>
              <Text style={styles.section}>Así quedaría</Text>
              <SwapPreview
                requester="Tú" partner={partner.name} dayA={dayA} dayB={dayB}
                requesterA={shiftOf(meId, dayA)?.name ?? null} partnerA={shiftOf(partner.id, dayA)?.name ?? null}
                requesterB={shiftOf(meId, dayB)?.name ?? null} partnerB={shiftOf(partner.id, dayB)?.name ?? null} />
              <TextInput style={styles.input} value={note} onChangeText={setNote} placeholder="Comentario (opcional)" maxLength={200} />
              <Pressable style={styles.button} onPress={send} disabled={busy}>
                {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Proponer el intercambio</Text>}
              </Pressable>
            </>
          )}
        </>
      )}
      {error && <Text style={styles.error}>{error}</Text>}
    </Screen>
  );
}

const local = themed(() => StyleSheet.create({
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderColor: tone('#dde5f3'), borderRadius: 10 },
  optionOn: { borderColor: tone('#1a5cf6'), backgroundColor: tone('#e8effe') },
  change: { color: tone('#1a5cf6'), fontSize: 15 },
}));
