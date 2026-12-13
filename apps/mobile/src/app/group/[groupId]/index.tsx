import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Switch, View } from 'react-native';
import { Text } from '../../../ui';
import { showAlert } from '../../../alert';
import { api, errorMessage } from '../../../api';
import { styles } from '../../../styles';
import { useLoad } from '../../../useLoad';
import { NotificationBell } from '../../../NotificationBell';
import { Screen } from '../../../Screen';

const ROLE_LABEL = { admin: 'Administrador del grupo', worker: 'Trabajador' } as const;

/** Un grupo: qué papel tienes y las acciones que te permite. */
export default function GroupScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const router = useRouter();
  const { data: group, error, setError, reload } = useLoad(() => api.group(groupId), [groupId]);
  const [deleting, setDeleting] = useState(false);
  const [switching, setSwitching] = useState(false);

  /** Organizador y trabajador, o solo organizador (A10). */
  async function setIWork(works: boolean) {
    setSwitching(true);
    setError(null);
    try {
      await api.setIWork(groupId, works);
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSwitching(false);
    }
  }

  /** Borrar el grupo (A5), tras avisar de que no se puede deshacer. */
  function confirmDelete() {
    if (!group) return;
    showAlert(
      `¿Borrar el grupo «${group.name}»?`,
      'Se borrará todo lo del grupo: el cuadrante, los turnos y ausencias, los ciclos, los festivos y las invitaciones. Sus miembros dejarán de verlo.\n\nNo se puede deshacer.',
      [{ text: 'Cancelar', style: 'cancel' }, { text: 'Borrar el grupo', style: 'destructive', onPress: () => void remove() }],
    );
  }

  async function remove() {
    setDeleting(true);
    try {
      await api.deleteGroup(groupId);
      router.back(); // vuelve a la lista de grupos, que se recarga sola
    } catch (e) {
      setError(errorMessage(e));
      setDeleting(false);
    }
  }

  const go = (screen: 'invite' | 'requests' | 'members' | 'turnos' | 'cuadrante' | 'solicitudes' | 'intercambios' | 'historico' | 'saldos') =>
    router.push({ pathname: `/group/[groupId]/${screen}`, params: { groupId } });

  if (!group && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  return (
    <Screen>
      <Stack.Screen options={{ title: group?.name ?? 'Grupo', headerRight: () => <NotificationBell /> }} />
      {error && <Text style={styles.error}>{error}</Text>}
      {group && (
        <>
          <Text style={styles.title}>{group.name}</Text>
          <Text style={styles.subtitle}>{group.myOrganizationAdmin ? 'Administrador de la organización' : group.myRole ? ROLE_LABEL[group.myRole] : 'No perteneces a este grupo'}</Text>
          {group.permissions.configure && group.iWork !== undefined && (
            <View style={[styles.row, styles.actions]}>
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>También trabajo en este grupo</Text>
                <Text style={styles.hint}>
                  {group.iWork ? 'Tienes tu propio cuadrante, como los demás. Desactívalo si solo organizas los turnos.'
                    : 'Solo organizas: no sales en el cuadrante ni pides días. Actívalo si también trabajas en el grupo.'}
                </Text>
              </View>
              {switching ? <ActivityIndicator /> : <Switch value={group.iWork} onValueChange={(v) => void setIWork(v)} />}
            </View>
          )}

          {(group.myRole || group.permissions.viewCollectiveRoster) && (
            <Pressable style={styles.button} onPress={() => go('cuadrante')}>
              <Text style={styles.buttonText}>Cuadrante</Text>
            </Pressable>
          )}
          {(group.permissions.createRequest || group.permissions.resolveRequests) && (
            <Pressable style={styles.button} onPress={() => go('solicitudes')}>
              <Text style={styles.buttonText}>{group.permissions.createRequest && group.permissions.resolveRequests ? 'Solicitudes'
                : group.permissions.createRequest ? 'Pedir días libres y mis solicitudes' : 'Solicitudes de días libres'}</Text>
            </Pressable>
          )}
          {(group.permissions.configure || (group.swapsEnabled && (group.myRole || group.permissions.resolveRequests))) && (
            <Pressable style={styles.button} onPress={() => go('intercambios')}>
              <Text style={styles.buttonText}>Intercambios de turno</Text>
            </Pressable>
          )}
          {(group.myRole || group.permissions.resolveRequests) && (
            <Pressable style={styles.button} onPress={() => go('historico')}>
              <Text style={styles.buttonText}>Histórico</Text>
            </Pressable>
          )}
          {(group.myRole || group.permissions.configure) && (
            <Pressable style={styles.button} onPress={() => go('saldos')}>
              <Text style={styles.buttonText}>Saldos de días</Text>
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
          {group.permissions.delete && (
            <Pressable style={{ marginTop: 32 }} onPress={confirmDelete} disabled={deleting} accessibilityRole="button">
              {deleting ? <ActivityIndicator /> : <Text style={[styles.link, styles.danger]}>Borrar el grupo</Text>}
            </Pressable>
          )}
        </>
      )}
    </Screen>
  );
}
