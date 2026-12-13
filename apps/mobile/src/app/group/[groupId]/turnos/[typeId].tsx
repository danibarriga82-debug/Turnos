import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text, TextInput } from '../../../../ui';
import { showAlert } from '../../../../alert';
import { api, errorMessage, type ShiftType } from '../../../../api';
import { Screen } from '../../../../Screen';
import { SHIFT_COLORS, hoursLabel, normalizeTime } from '../../../../shift-types';
import { styles } from '../../../../styles';
import { themed } from '../../../../theme';

/**
 * Crear o editar un turno o una ausencia (B1, T1, T2).
 * typeId = «nuevo» para crear; entonces kind dice si es turno o ausencia.
 */
export default function ShiftTypeScreen() {
  const { groupId, typeId, kind: kindParam } = useLocalSearchParams<{ groupId: string; typeId: string; kind?: ShiftType['kind'] }>();
  const router = useRouter();
  const isNew = typeId === 'nuevo';

  const [current, setCurrent] = useState<ShiftType | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(SHIFT_COLORS[0]!);
  const [withHours, setWithHours] = useState(false);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  // Horario partido (C1): segundo tramo.
  const [split, setSplit] = useState(false);
  const [startsAt2, setStartsAt2] = useState('');
  const [endsAt2, setEndsAt2] = useState('');
  const [isHealth, setIsHealth] = useState(false);
  const [isNight, setIsNight] = useState(false);
  // Un permiso nuevo, por norma general, se puede pedir.
  const [requestable, setRequestable] = useState(isNew);
  const [annualDays, setAnnualDays] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const kind: ShiftType['kind'] = current?.kind ?? (kindParam === 'absence' ? 'absence' : 'shift');

  useEffect(() => {
    if (isNew) return;
    api.shiftTypes(groupId)
      .then((types) => {
        const type = types.find((t) => t.id === typeId);
        if (!type) throw new Error('Turno o ausencia no encontrado');
        setCurrent(type);
        setName(type.name);
        setColor(type.color);
        setWithHours(type.startsAt !== null);
        setStartsAt(type.startsAt ?? '');
        setEndsAt(type.endsAt ?? '');
        setSplit(type.startsAt2 !== null);
        setStartsAt2(type.startsAt2 ?? '');
        setEndsAt2(type.endsAt2 ?? '');
        setIsHealth(type.isHealth);
        setIsNight(type.isNight);
        setRequestable(type.requestable);
        setAnnualDays(type.annualDays === null ? '' : String(type.annualDays));
      })
      .catch((e) => setError(errorMessage(e)));
  }, [groupId, typeId, isNew]);

  // Horas escritas («7:00», «0700»...) ya normalizadas, o el motivo por el que no valen.
  const start = withHours ? normalizeTime(startsAt) : null;
  const end = withHours ? normalizeTime(endsAt) : null;
  const start2 = withHours && split ? normalizeTime(startsAt2) : null;
  const end2 = withHours && split ? normalizeTime(endsAt2) : null;
  const hoursError = withHours && (!start || !end) ? 'Escribe las dos horas, por ejemplo 07:00 y 15:00'
    : withHours && split && (!start2 || !end2) ? 'Escribe las dos horas del segundo tramo, por ejemplo 16:00 y 20:00'
    : null;

  // Días al año (R3): vacío = sin saldo.
  const days = annualDays.trim() === '' ? null : Number(annualDays.trim());
  const daysError = days !== null && (!Number.isInteger(days) || days < 0 || days > 366) ? 'Los días al año son un número entre 0 y 366, o vacío' : null;

  async function save() {
    if (hoursError) return setError(hoursError);
    if (kind === 'absence' && daysError) return setError(daysError);
    setBusy(true);
    setError(null);
    try {
      const input = { name: name.trim(), color, startsAt: start, endsAt: end, startsAt2: start2, endsAt2: end2, isHealth: kind === 'absence' && isHealth, requestable: kind === 'absence' && requestable, isNight: kind === 'shift' && isNight,
        ...(kind === 'absence' ? { annualDays: days } : {}) };
      if (isNew) await api.createShiftType(groupId, { kind, ...input });
      else await api.updateShiftType(groupId, typeId, input);
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function setArchived(archived: boolean) {
    setBusy(true);
    try {
      await api.updateShiftType(groupId, typeId, { archived });
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function confirmArchive() {
    showAlert(
      `¿Retirar «${current?.name}»?`,
      'Dejará de ofrecerse al hacer el cuadrante. Los días que ya lo tienen no cambian. Puedes volver a activarlo cuando quieras.',
      [{ text: 'Cancelar', style: 'cancel' }, { text: 'Retirar', style: 'destructive', onPress: () => setArchived(true) }],
    );
  }

  if (!isNew && !current && !error) return <Screen><ActivityIndicator /></Screen>;

  const title = isNew ? (kind === 'shift' ? 'Nuevo turno' : 'Nueva ausencia') : current?.name ?? '';

  return (
    <Screen>
      <Stack.Screen options={{ title }} />
      <TextInput
        style={styles.input} value={name} onChangeText={setName} maxLength={40}
        placeholder={kind === 'shift' ? 'Nombre (por ejemplo, Mañana)' : 'Nombre (por ejemplo, Formación)'}
      />

      <Text style={styles.section}>Color</Text>
      <View style={styles.wrap}>
        {/* Si el color guardado no está en la paleta, se muestra el primero para no perderlo. */}
        {(current && !SHIFT_COLORS.includes(current.color) ? [current.color, ...SHIFT_COLORS] : SHIFT_COLORS).map((c) => (
          <Pressable
            key={c} onPress={() => setColor(c)} accessibilityLabel={`Color ${c}`}
            style={[styles.swatch, { width: 36, height: 36, backgroundColor: c }, color === c && styles.swatchSelected]}
          />
        ))}
      </View>

      {kind === 'shift' && (
        <>
          <View style={[styles.actions, { marginTop: 16 }]}>
            <Text style={[styles.rowTitle, styles.flex]}>Con horario</Text>
            <Switch value={withHours} onValueChange={setWithHours} />
          </View>
          {withHours && (
            <>
              <View style={styles.actions}>
                <TextInput
                  style={[styles.input, styles.flex]} value={startsAt} onChangeText={setStartsAt}
                  placeholder="Empieza (07:00)" keyboardType="numbers-and-punctuation" maxLength={5}
                />
                <TextInput
                  style={[styles.input, styles.flex]} value={endsAt} onChangeText={setEndsAt}
                  placeholder="Acaba (15:00)" keyboardType="numbers-and-punctuation" maxLength={5}
                />
              </View>
              <View style={styles.actions}>
                <Text style={[styles.rowTitle, styles.flex]}>Horario partido</Text>
                <Switch value={split} onValueChange={setSplit} />
              </View>
              {split && (
                <View style={styles.actions}>
                  <TextInput
                    style={[styles.input, styles.flex]} value={startsAt2} onChangeText={setStartsAt2}
                    placeholder="Vuelve (16:00)" keyboardType="numbers-and-punctuation" maxLength={5}
                  />
                  <TextInput
                    style={[styles.input, styles.flex]} value={endsAt2} onChangeText={setEndsAt2}
                    placeholder="Acaba (20:00)" keyboardType="numbers-and-punctuation" maxLength={5}
                  />
                </View>
              )}
              {start && end && (
                <Text style={styles.hint}>{hoursLabel({ startsAt: start, endsAt: end, startsAt2: start2, endsAt2: end2 })}</Text>
              )}
            </>
          )}
          {!withHours && <Text style={styles.hint}>Sin horario, el turno solo tiene nombre y no cuenta horas.</Text>}
        </>
      )}

      {kind === 'shift' && (
        <>
          <View style={[styles.actions, { marginTop: 16 }]}>
            <Text style={[styles.rowTitle, styles.flex]}>Es de noche</Text>
            <Switch value={isNight} onValueChange={setIsNight} />
          </View>
          <Text style={styles.hint}>
            Las normas de reparto de días libres distinguen las noches: tienen preferencia quienes han librado menos noches.
          </Text>
        </>
      )}

      {kind === 'absence' && (
        <>
          <View style={[styles.actions, { marginTop: 16 }]}>
            <Text style={[styles.rowTitle, styles.flex]}>Es de salud</Text>
            <Switch value={isHealth} disabled={current?.fixed && current.isHealth} onValueChange={(v) => {
              setIsHealth(v);
              // Una ausencia de salud nueva no se pide: se avisa.
              if (v && isNew) setRequestable(false);
            }} />
          </View>
          <Text style={styles.hint}>
            Una ausencia de salud (como una baja médica) es un dato protegido: los compañeros siempre la ven como «Libre».
          </Text>
        </>
      )}

      {kind === 'absence' && (
        <>
          <View style={[styles.actions, { marginTop: 16 }]}>
            <Text style={[styles.rowTitle, styles.flex]}>Días al año</Text>
            <TextInput style={[styles.input, local.days]} value={annualDays} onChangeText={setAnnualDays}
              placeholder="Sin límite" keyboardType="number-pad" maxLength={3} />
          </View>
          <Text style={styles.hint}>
            Cuántos días de esta ausencia tiene cada persona al año (por ejemplo, 22 de vacaciones). La app descuenta lo
            aprobado y muestra lo que queda. Déjalo vacío si no lleva saldo. Se puede ajustar a una persona en «Saldos de días».
          </Text>
        </>
      )}

      {kind === 'absence' && (
        <>
          <View style={[styles.actions, { marginTop: 16 }]}>
            <Text style={[styles.rowTitle, styles.flex]}>Los trabajadores lo pueden pedir</Text>
            <Switch value={requestable} onValueChange={setRequestable} />
          </View>
          <Text style={styles.hint}>
            Si está activado, los trabajadores pueden pedir días libres por este motivo desde la app y un administrador los aprueba.
          </Text>
        </>
      )}

      {error && <Text style={styles.error}>{error}</Text>}

      <Pressable style={styles.button} onPress={save} disabled={busy || !name.trim()}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{isNew ? 'Crear' : 'Guardar'}</Text>}
      </Pressable>

      {current && !current.fixed && (
        current.archived ? (
          <Pressable onPress={() => setArchived(false)} disabled={busy}>
            <Text style={styles.link}>Volver a activar</Text>
          </Pressable>
        ) : (
          <Pressable onPress={confirmArchive} disabled={busy}>
            <Text style={[styles.link, styles.danger]}>Retirar</Text>
          </Pressable>
        )
      )}
      {current?.fixed && (
        <Text style={styles.hint}>Viene con la app: puedes cambiar su nombre y su color, pero no retirarla.</Text>
      )}
    </Screen>
  );
}

const local = themed(() => StyleSheet.create({
  days: { width: 110, textAlign: 'center' },
}));
