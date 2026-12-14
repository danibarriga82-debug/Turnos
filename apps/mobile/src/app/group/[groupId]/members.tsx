import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Switch, Text } from '../../../ui';
import { api, errorMessage } from '../../../api';
import { styles } from '../../../styles';
import { useLoad } from '../../../useLoad';
import { Screen } from '../../../Screen';
import { tone } from '../../../theme';

/**
 * Miembros del grupo (I9): todos ven quién está; los administradores
 * además deciden si los trabajadores ven la lista y quién puede invitar (I1, I8).
 */
export default function MembersScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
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
    <Screen>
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
      {data?.members.map((item) => (
          <View key={item.id} style={[styles.row, styles.actions]}>
            {/* Los administradores abren el perfil de cada persona (U1). */}
            <Pressable style={styles.flex} disabled={!permissions?.grantInvite} accessibilityRole={permissions?.grantInvite ? 'button' : undefined}
              onPress={() => router.push({ pathname: '/group/[groupId]/persona/[userId]', params: { groupId, userId: item.id } })}>
              <Text style={[styles.rowTitle, permissions?.grantInvite && { color: tone('#1a5cf6') }]}>{item.name}{permissions?.grantInvite ? ' ›' : ''}</Text>
              <Text style={styles.hint}>
                {item.organizationAdmin ? 'Administrador de la organización' : item.role === 'admin' ? 'Administrador' : 'Trabajador'}
                {item.email ? ` · ${item.email}` : ''}
              </Text>
            </Pressable>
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
      ))}
    </Screen>
  );
}
