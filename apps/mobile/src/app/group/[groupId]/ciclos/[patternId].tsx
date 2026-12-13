import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Text, TextInput } from '../../../../ui';
import { showAlert } from '../../../../alert';
import { api, errorMessage, type ShiftType } from '../../../../api';
import { Screen } from '../../../../Screen';
import { ShiftChip } from '../../../../ShiftChip';
import { styles } from '../../../../styles';

/**
 * Crear o editar un ciclo (P1, P4): se toca un turno para añadirlo al final
 * de la secuencia y se toca un paso de la secuencia para quitarlo.
 */
export default function PatternScreen() {
  const { groupId, patternId } = useLocalSearchParams<{ groupId: string; patternId: string }>();
  const router = useRouter();
  const isNew = patternId === 'nuevo';
  const [types, setTypes] = useState<ShiftType[] | null>(null);
  const [name, setName] = useState('');
  const [steps, setSteps] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([api.shiftTypes(groupId), isNew ? Promise.resolve([]) : api.patterns(groupId)])
      .then(([all, patterns]) => {
        setTypes(all.filter((t) => !t.archived));
        const current = patterns.find((p) => p.id === patternId);
        if (!isNew && !current) throw new Error('Ciclo no encontrado');
        if (current) { setName(current.name); setSteps(current.steps); }
      })
      .catch((e) => setError(errorMessage(e)));
  }, [groupId, patternId, isNew]);

  if (!types) return <Screen>{error ? <Text style={styles.error}>{error}</Text> : <ActivityIndicator />}</Screen>;
  const byId = new Map(types.map((t) => [t.id, t]));

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      router.back();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  const save = () => run(() => isNew
    ? api.createPattern(groupId, name.trim(), steps)
    : api.updatePattern(groupId, patternId, { name: name.trim(), steps }));

  const palette = (kind: ShiftType['kind'], title: string) => (
    <>
      <Text style={styles.hint}>{title}</Text>
      <View style={styles.wrap}>
        {types.filter((t) => t.kind === kind).map((t) => (
          <Pressable key={t.id} style={{ alignItems: 'center', width: 64 }} onPress={() => setSteps([...steps, t.id])}
            accessibilityLabel={`Añadir ${t.name}`}>
            <ShiftChip type={t} size={36} />
            <Text style={[styles.hint, { fontSize: 11, textAlign: 'center' }]} numberOfLines={1}>{t.name}</Text>
          </Pressable>
        ))}
      </View>
    </>
  );

  return (
    <Screen>
      <Stack.Screen options={{ title: isNew ? 'Nuevo ciclo' : name || 'Ciclo' }} />
      <TextInput style={styles.input} value={name} onChangeText={setName} maxLength={40} placeholder="Nombre (por ejemplo, 6x6)" />

      <Text style={styles.section}>Secuencia{steps.length ? ` · ${steps.length} ${steps.length === 1 ? 'día' : 'días'}` : ''}</Text>
      {steps.length === 0 && <Text style={styles.hint}>Toca los turnos de abajo en orden, empezando por el primer día del ciclo.</Text>}
      <View style={[styles.wrap, { gap: 6 }]}>
        {steps.map((id, i) => {
          const type = byId.get(id);
          return (
            <Pressable key={i} style={{ alignItems: 'center' }} onPress={() => setSteps(steps.filter((_, j) => j !== i))}
              accessibilityLabel={`Quitar el día ${i + 1}`}>
              {type ? <ShiftChip type={type} size={34} /> : <Text style={styles.error}>?</Text>}
              <Text style={[styles.hint, { fontSize: 10 }]}>{i + 1}</Text>
            </Pressable>
          );
        })}
      </View>
      {steps.length > 0 && (
        <View style={styles.actions}>
          <Text style={[styles.hint, styles.flex]}>Toca un día de la secuencia para quitarlo.</Text>
          <Pressable onPress={() => setSteps([])}><Text style={[styles.link, styles.danger, { marginTop: 0 }]}>Vaciar</Text></Pressable>
        </View>
      )}

      <Text style={styles.section}>Añadir al final</Text>
      {palette('shift', 'Turnos')}
      {palette('absence', 'Ausencias y días libres')}

      {error && <Text style={styles.error}>{error}</Text>}
      <Pressable style={styles.button} disabled={busy || !name.trim() || steps.length === 0} onPress={save}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{isNew ? 'Crear ciclo' : 'Guardar'}</Text>}
      </Pressable>
      {!isNew && (
        <Pressable disabled={busy} onPress={() => showAlert(`¿Retirar «${name}»?`, 'Deja de estar en la lista. Lo que ya puso en el cuadrante no cambia.',
          [{ text: 'Cancelar', style: 'cancel' }, { text: 'Retirar', style: 'destructive', onPress: () => run(() => api.updatePattern(groupId, patternId, { archived: true })) }])}>
          <Text style={[styles.link, styles.danger]}>Retirar</Text>
        </Pressable>
      )}
    </Screen>
  );
}
