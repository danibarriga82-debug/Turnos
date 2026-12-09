import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { api } from '../../../api';
import { styles } from '../../../styles';
import { useLoad } from '../../../useLoad';
import { Screen } from '../../../Screen';

const ROLE_LABEL = { admin: 'Administrador del grupo', worker: 'Trabajador' } as const;

/** Un grupo: qué papel tienes y las acciones que te permite. */
export default function GroupScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const { data: group, error } = useLoad(() => api.group(groupId), [groupId]);

  const go = (screen: 'invite' | 'requests' | 'members' | 'turnos' | 'cuadrante') =>
    router.push({ pathname: `/group/[groupId]/${screen}`, params: { groupId } });

  if (!group && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  return (
    <Screen>
      <Stack.Screen options={{ title: group?.name ?? 'Grupo' }} />
      {error && <Text style={styles.error}>{error}</Text>}
      {group && (
        <>
          <Text style={styles.title}>{group.name}</Text>
          <Text style={styles.subtitle}>{group.myRole ? ROLE_LABEL[group.myRole] : 'No perteneces a este grupo'}</Text>

          {(group.myRole || group.permissions.viewCollectiveRoster) && (
            <Pressable style={styles.button} onPress={() => go('cuadrante')}>
              <Text style={styles.buttonText}>Cuadrante</Text>
            </Pressable>
          )}
          {group.permissions.invite && (
            <Pressable style={styles.button} onPress={() => go('invite')}>
              <Text style={styles.buttonText}>Invitar al grupo</Text>
            </Pressable>
          )}
          {group.permissions.resolveJoinRequests && (
            <Pressable style={styles.button} onPress={() => go('requests')}>
              <Text style={styles.buttonText}>Solicitudes para entrar</Text>
            </Pressable>
          )}
          {group.permissions.configure && (
            <Pressable style={styles.button} onPress={() => go('turnos')}>
              <Text style={styles.buttonText}>Turnos y ausencias</Text>
            </Pressable>
          )}
          {group.permissions.viewMembers && (
            <Pressable style={styles.button} onPress={() => go('members')}>
              <Text style={styles.buttonText}>{group.permissions.grantInvite ? 'Miembros y permisos' : 'Miembros del grupo'}</Text>
            </Pressable>
          )}
        </>
      )}
    </Screen>
  );
}
