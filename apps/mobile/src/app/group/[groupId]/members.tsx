import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, FlatList, Switch, Text, View } from 'react-native';
import { api, errorMessage } from '../../../api';
import { styles } from '../../../styles';
import { useLoad } from '../../../useLoad';

/** Miembros del grupo y su permiso de invitar (I1, I8). */
export default function MembersScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const { data, error, setError, reload } = useLoad(() => api.members(groupId), [groupId]);

  async function toggle(userId: string, canInvite: boolean) {
    try {
      await api.setCanInvite(groupId, userId, canInvite);
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <View style={styles.screen}>
      {error && <Text style={styles.error}>{error}</Text>}
      {!data && !error && <ActivityIndicator />}
      <FlatList
        data={data ?? []}
        keyExtractor={(m) => m.id}
        renderItem={({ item }) => (
          <View style={[styles.row, styles.actions]}>
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>{item.name}</Text>
              <Text style={styles.hint}>{item.role === 'admin' ? 'Administrador (siempre puede invitar)' : 'Trabajador'}</Text>
            </View>
            {item.role === 'worker' && (
              <View style={styles.center}>
                <Switch value={item.canInvite} onValueChange={(v) => toggle(item.id, v)} />
                <Text style={styles.hint}>Puede invitar</Text>
              </View>
            )}
          </View>
        )}
      />
    </View>
  );
}
