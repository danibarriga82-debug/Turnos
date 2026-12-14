import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Switch, Text } from '../../../ui';
import { showAlert } from '../../../alert';
import { api, errorMessage } from '../../../api';
import { styles } from '../../../styles';
import { useLoad } from '../../../useLoad';
import { ListCard } from '../../../ListCard';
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

  type Screen_ = 'invite' | 'requests' | 'members' | 'turnos' | 'cuadrante' | 'solicitudes' | 'solicitudes/normas' | 'intercambios' | 'historico' | 'saldos' | 'funciones';
  const go = (screen: Screen_) =>
    router.push({ pathname: `/group/[groupId]/${screen}`, params: { groupId } });

  if (!group && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  // El menú (U4): lo del día a día arriba y lo de administrar el grupo aparte.
  type Item = { screen: Screen_; title: string; detail: string };
  const p = group?.permissions;
  const daily: Item[] = !group || !p ? [] : [
    ...(group.requestsEnabled !== false && (p.createRequest || p.resolveRequests) ? [{
      screen: 'solicitudes' as const,
      title: p.createRequest && p.resolveRequests ? 'Solicitudes' : p.createRequest ? 'Pedir días libres' : 'Solicitudes de días libres',
      detail: p.resolveRequests ? 'Pedir días y aprobar o rechazar los de todos' : 'Pedir días y ver cómo van tus solicitudes',
    }] : []),
    ...(group.swapsEnabled && (p.configure || group.myRole || p.resolveRequests) ? [{
      screen: 'intercambios' as const, title: 'Intercambios de turno', detail: 'Cambiar un turno con un compañero',
    }] : []),
    ...(group.myRole || p.resolveRequests ? [{
      screen: 'historico' as const, title: 'Histórico',
      detail: p.configure ? 'Todo lo pedido y cambiado, y comparar empleados' : 'Todo lo que has pedido y cambiado',
    }] : []),
    ...(group.balancesEnabled !== false && (group.myRole || p.configure) ? [{
      screen: 'saldos' as const, title: 'Saldos de días',
      detail: p.configure ? 'Cuántos días le quedan a cada uno de cada permiso' : 'Cuántos días te quedan de cada permiso',
    }] : []),
  ];
  const admin: Item[] = !group || !p ? [] : [
    ...(p.invite ? [{ screen: 'invite' as const, title: 'Invitar al grupo', detail: 'Un código o un enlace para que entren' }] : []),
    ...(p.resolveJoinRequests ? [{ screen: 'requests' as const, title: 'Solicitudes para entrar', detail: 'Quién ha pedido entrar en el grupo' }] : []),
    ...(p.viewMembers ? [{ screen: 'members' as const, title: p.grantInvite ? 'Miembros y permisos' : 'Miembros del grupo', detail: 'Quién está en el grupo y qué puede hacer' }] : []),
    ...(p.configure && group.requestsEnabled !== false ? [{
      screen: 'solicitudes/normas' as const, title: 'Normas para librar',
      detail: 'Cuántos pueden librar a la vez, a quién le toca y quién aprueba',
    }] : []),
    ...(p.configure ? [{ screen: 'turnos' as const, title: 'Turnos y ausencias', detail: 'Los turnos, los permisos y cuáles se pueden pedir' }] : []),
    ...(p.configure ? [{ screen: 'funciones' as const, title: 'Funciones del grupo', detail: 'Apagar lo que el grupo no usa: pedir días, intercambios, saldos' }] : []),
  ];

  return (
    <Screen>
      <Stack.Screen options={{ title: group?.name ?? 'Grupo' }} />
      {error && <Text style={styles.error}>{error}</Text>}
      {group && (
        <>
          <Text style={styles.title}>{group.name}</Text>
          <Text style={styles.subtitle}>{group.myOrganizationAdmin ? 'Administrador de la organización' : group.myRole ? ROLE_LABEL[group.myRole] : 'No perteneces a este grupo'}</Text>
          {(group.myRole || group.permissions.viewCollectiveRoster) && (
            <Pressable style={[styles.button, { marginTop: 8 }]} onPress={() => go('cuadrante')}>
              <Text style={styles.buttonText}>Cuadrante</Text>
            </Pressable>
          )}

          {daily.length > 0 && <Text style={styles.section}>Día a día</Text>}
          {daily.map((item) => <ListCard key={item.screen} title={item.title} detail={item.detail} onPress={() => go(item.screen)} />)}

          {admin.length > 0 && <Text style={styles.section}>Administración</Text>}
          {admin.map((item) => <ListCard key={item.screen} title={item.title} detail={item.detail} onPress={() => go(item.screen)} />)}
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
