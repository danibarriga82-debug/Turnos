import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Text } from '../../../../ui';
import { api } from '../../../../api';
import { Screen } from '../../../../Screen';
import { ShiftChip } from '../../../../ShiftChip';
import { styles } from '../../../../styles';
import { useLoad } from '../../../../useLoad';

/** Ciclos guardados del grupo (P4): crearlos, editarlos y aplicarlos. */
export default function PatternsScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const { data, error } = useLoad(async () => {
    const [patterns, types] = await Promise.all([api.patterns(groupId), api.shiftTypes(groupId)]);
    return { patterns, types: new Map(types.map((t) => [t.id, t])) };
  }, [groupId]);

  const open = (patternId: string) => router.push({ pathname: '/group/[groupId]/ciclos/[patternId]', params: { groupId, patternId } });
  const apply = (patternId: string) => router.push({ pathname: '/group/[groupId]/ciclos/aplicar', params: { groupId, patternId } });

  return (
    <Screen>
      <Text style={styles.hint}>
        Un ciclo es una secuencia de turnos que se repite en bucle, por ejemplo 6x6: dos mañanas, dos tardes, dos noches, saliente y cinco libres.
        Créalo una vez y aplícalo desde el día que quieras hasta cuando quieras.
      </Text>
      {error && <Text style={styles.error}>{error}</Text>}
      {!data && !error && <ActivityIndicator />}
      {data?.patterns.map((p) => (
        <View key={p.id} style={styles.row}>
          <Pressable onPress={() => open(p.id)}>
            <Text style={styles.rowTitle}>{p.name}</Text>
            <Text style={styles.hint}>Ciclo de {p.steps.length} {p.steps.length === 1 ? 'día' : 'días'}</Text>
            <View style={[styles.wrap, { gap: 3, marginTop: 6 }]}>
              {p.steps.map((id, i) => {
                const type = data.types.get(id);
                return type ? <ShiftChip key={i} type={type} size={22} /> : null;
              })}
            </View>
          </Pressable>
          <Pressable style={[styles.button, { marginTop: 8 }]} onPress={() => apply(p.id)}>
            <Text style={styles.buttonText}>Aplicar al cuadrante</Text>
          </Pressable>
        </View>
      ))}
      {data && data.patterns.length === 0 && <Text style={styles.hint}>Todavía no hay ciclos.</Text>}
      <Pressable style={styles.buttonSecondary} onPress={() => open('nuevo')}>
        <Text style={styles.buttonSecondaryText}>Nuevo ciclo</Text>
      </Pressable>
    </Screen>
  );
}
