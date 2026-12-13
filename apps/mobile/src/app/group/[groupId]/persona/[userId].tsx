import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text } from '../../../../ui';
import { showAlert } from '../../../../alert';
import { api, errorMessage } from '../../../../api';
import { Avatar } from '../../../../Avatar';
import { toSpanishDate } from '../../../../calendar';
import { Screen } from '../../../../Screen';
import { styles } from '../../../../styles';
import { useLoad } from '../../../../useLoad';
import { themed, tone } from '../../../../theme';

/** Perfil de un miembro (U1), para quien lo administra. Lo rellena la propia persona. */
export default function MemberProfileScreen() {
  const { groupId, userId } = useLocalSearchParams<{ groupId: string; userId: string }>();
  const { data: p, error, setError, reload } = useLoad(() => api.memberProfile(groupId, userId), [groupId, userId]);
  const [busy, setBusy] = useState(false);

  /** Nombrar administrador de la organización o quitarle el papel (A8). */
  function toggleOrgAdmin(admin: boolean) {
    if (!p?.organizationId) return;
    const orgId = p.organizationId;
    const run = async () => {
      setBusy(true);
      setError(null);
      try {
        await api.setOrganizationAdmin(orgId, userId, admin);
        await reload();
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setBusy(false);
      }
    };
    showAlert(
      admin ? `¿Nombrar a ${p.name} administrador de la organización?` : `¿Quitar a ${p.name} como administrador de la organización?`,
      admin ? 'Podrá gestionar todos sus grupos, nombrar a otros administradores y borrar la organización.'
        : 'Dejará de gestionar los grupos de la organización, salvo los que administre por su cuenta.',
      [{ text: 'Cancelar', style: 'cancel' }, { text: admin ? 'Nombrar' : 'Quitar', style: admin ? 'default' : 'destructive', onPress: () => void run() }],
    );
  }

  /** Quitar del grupo (A9), tras avisar de lo que pasa. */
  function confirmRemove() {
    if (!p) return;
    showAlert(
      `¿Quitar a ${p.name} del grupo?`,
      'Dejará de ver el grupo al momento. Sus días en el cuadrante, su histórico y sus saldos se quedan. '
        + 'Sus solicitudes e intercambios pendientes en este grupo se anulan.\n\n'
        + 'Podrá volver a entrar con una invitación, si un administrador la aprueba.',
      [{ text: 'Cancelar', style: 'cancel' }, { text: 'Quitar del grupo', style: 'destructive', onPress: () => void remove() }],
    );
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api.removeMember(groupId, userId);
      router.back(); // vuelve a la lista de miembros, que se recarga
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  if (!p && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  const row = (label: string, value: string | null) => (
    <View style={styles.row}>
      <Text style={styles.hint}>{label}</Text>
      <Text style={[styles.rowTitle, !value && local.empty]}>{value ?? 'Sin rellenar'}</Text>
    </View>
  );

  return (
    <Screen>
      <Stack.Screen options={{ title: p?.name ?? 'Perfil' }} />
      {error && <Text style={styles.error}>{error}</Text>}
      {p && (
        <>
          <View style={local.top}>
            <Avatar photo={p.photo} name={p.name} size={112} />
            <Text style={styles.title}>{p.name}</Text>
            <Text style={styles.hint}>{p.orgAdmin ? 'Administrador de la organización' : p.role === 'admin' ? 'Administrador' : 'Trabajador'} · {p.email}</Text>
          </View>
          {row('Puesto o categoría', p.position)}
          {row('Número de carnet profesional', p.badgeNumber)}
          {row('Fecha de ingreso', p.startDate ? toSpanishDate(p.startDate) : null)}
          {row('En el grupo desde', toSpanishDate(p.joinedAt))}
          <Text style={styles.hint}>Estos datos los pone la propia persona en su perfil.</Text>
          {p.canManageOrganization && (
            <View style={[styles.row, styles.actions, local.admin]}>
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>Administrador de la organización</Text>
                <Text style={styles.hint}>Gestiona todos sus grupos. Tiene que haber al menos uno.</Text>
              </View>
              {busy ? <ActivityIndicator /> : <Switch value={p.orgAdmin === true} onValueChange={toggleOrgAdmin} />}
            </View>
          )}
          {p.canRemove && (
            <Pressable style={local.remove} onPress={confirmRemove} disabled={busy} accessibilityRole="button">
              <Text style={[styles.link, styles.danger]}>Quitar del grupo</Text>
            </Pressable>
          )}
        </>
      )}
    </Screen>
  );
}

const local = themed(() => StyleSheet.create({
  top: { alignItems: 'center', gap: 6, marginBottom: 8 },
  empty: { color: tone('#999') },
  admin: { marginTop: 16 },
  remove: { marginTop: 32 },
}));
