import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Switch, View } from 'react-native';
import { Text } from '../../../ui';
import { api, errorMessage, type GroupFeatures } from '../../../api';
import { Screen } from '../../../Screen';
import { styles } from '../../../styles';
import { useLoad } from '../../../useLoad';

const FEATURES: { key: keyof GroupFeatures; title: string; on: string; off: string }[] = [
  {
    key: 'requestsEnabled', title: 'Pedir días libres',
    on: 'Cada uno pide sus días desde la app y quien aprueba los acepta o rechaza.',
    off: 'Nadie puede pedir días por la app. Las solicitudes que ya estaban pendientes se quedan como están; al volver a activarlo se pueden resolver.',
  },
  {
    key: 'swapsEnabled', title: 'Intercambios de turno',
    on: 'Los compañeros se pueden proponer cambiar un turno. Las normas, en «Intercambios de turno».',
    off: 'Nadie puede proponer intercambios de turno.',
  },
  {
    key: 'balancesEnabled', title: 'Saldos de días',
    on: 'Cada uno ve cuántos días le quedan de cada permiso.',
    off: 'No sale en el menú de nadie. Lo que ya está guardado no se pierde.',
  },
];

/** Funciones del grupo (A11): el administrador apaga lo que su grupo no usa y desaparece del menú. */
export default function FeaturesScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const { data: group, error, setError, reload } = useLoad(() => api.group(groupId), [groupId]);
  const [busy, setBusy] = useState<keyof GroupFeatures | null>(null);

  async function set(key: keyof GroupFeatures, value: boolean) {
    setBusy(key);
    setError(null);
    try {
      await api.setGroupFeatures(groupId, { [key]: value });
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  if (!group && !error) return <View style={styles.center}><ActivityIndicator /></View>;
  return (
    <Screen>
      <Text style={styles.hint}>Apaga lo que tu grupo no usa: desaparece del menú de todos y la app queda más sencilla. Lo puedes volver a encender cuando quieras.</Text>
      {error && <Text style={styles.error}>{error}</Text>}
      {group && FEATURES.map((f) => {
        const value = (group as unknown as Partial<GroupFeatures>)[f.key] ?? true;
        return (
          <View key={f.key} style={[styles.row, styles.actions]}>
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>{f.title}</Text>
              <Text style={styles.hint}>{value ? f.on : f.off}</Text>
            </View>
            {busy === f.key ? <ActivityIndicator />
              : <Switch accessibilityLabel={f.title} value={value} onValueChange={(v) => void set(f.key, v)} />}
          </View>
        );
      })}
    </Screen>
  );
}
