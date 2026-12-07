import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { api, errorMessage } from '../../../api';
import { styles } from '../../../styles';
import { useLoad } from '../../../useLoad';

/** Solicitudes pendientes para entrar al grupo. Solo administradores (I7). */
export default function RequestsScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const { data, error, setError, reload } = useLoad(() => api.joinRequests(groupId), [groupId]);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function resolve(requestId: string, approve: boolean) {
    setBusyId(requestId);
    try {
      await api.resolveJoinRequest(groupId, requestId, approve);
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <View style={styles.screen}>
      {error && <Text style={styles.error}>{error}</Text>}
      {!data && !error && <ActivityIndicator />}
      <FlatList
        data={data ?? []}
        keyExtractor={(r) => r.id}
        ListEmptyComponent={data ? <Text style={styles.hint}>No hay solicitudes pendientes.</Text> : undefined}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Text style={styles.rowTitle}>{item.name}</Text>
            <Text style={styles.hint}>{item.email}</Text>
            {busyId === item.id ? <ActivityIndicator /> : (
              <View style={styles.actions}>
                <Pressable style={[styles.button, styles.flex]} onPress={() => resolve(item.id, true)}>
                  <Text style={styles.buttonText}>Aprobar</Text>
                </Pressable>
                <Pressable style={[styles.buttonSecondary, styles.flex]} onPress={() => resolve(item.id, false)}>
                  <Text style={styles.buttonSecondaryText}>Rechazar</Text>
                </Pressable>
              </View>
            )}
          </View>
        )}
      />
      <Text style={styles.hint}>Quien se aprueba entra como trabajador: ve el calendario y puede pedir días, pero no aprueba solicitudes.</Text>
    </View>
  );
}
