import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, FlatList, Switch, Text, View } from 'react-native';
import { api, errorMessage } from '../../../api';
import { styles } from '../../../styles';
import { useLoad } from '../../../useLoad';

/**
 * Miembros del grupo (I9): todos ven quién está; los administradores
 * además deciden si los trabajadores ven la lista y quién puede invitar (I1, I8).
 */
export default function MembersScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const { data, error, setError, reload } = useLoad(
    async () => {
      const [group, members] = await Promise.all([api.group(groupId), api.members(groupId)]);
      return { group, members };
    },
    [groupId],
  );

  async function change(action: () => Promise<unknown>) {
    try {
      await action();
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const permissions = data?.group.permissions;

  return (
    <View style={styles.screen}>
      {error && <Text style={styles.error}>{error}</Text>}
      {!data && !error && <ActivityIndicator />}
      {data && permissions?.configure && (
        <View style={[styles.row, styles.actions]}>
          <View style={styles.flex}>
            <Text style={styles.rowTitle}>Los trabajadores ven esta lista</Text>
            <Text style={styles.hint}>Si lo desactivas, solo la verán los administradores.</Text>
          </View>
          <Switch
            value={data.group.settings.membersVisibleToWorkers}
            onValueChange={(v) => change(() => api.updateGroupSettings(groupId, { membersVisibleToWorkers: v }))}
          />
        </View>
      )}
      <FlatList
        data={data?.members ?? []}
        keyExtractor={(m) => m.id}
        renderItem={({ item }) => (
          <View style={[styles.row, styles.actions]}>
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>{item.name}</Text>
              <Text style={styles.hint}>
                {item.role === 'admin' ? 'Administrador' : 'Trabajador'}
                {item.email ? ` · ${item.email}` : ''}
              </Text>
            </View>
            {permissions?.grantInvite && item.role === 'worker' && (
              <View style={styles.center}>
                <Switch
                  value={item.canInvite === true}
                  onValueChange={(v) => change(() => api.setCanInvite(groupId, item.id, v))}
                />
                <Text style={styles.hint}>Puede invitar</Text>
              </View>
            )}
          </View>
        )}
      />
    </View>
  );
}
