import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, View } from 'react-native';
import { showAlert } from '../../../../alert';
import { api, errorMessage } from '../../../../api';
import { Avatar } from '../../../../Avatar';
import { toSpanishDate } from '../../../../calendar';
import { Screen } from '../../../../Screen';
import { styles } from '../../../../styles';
import { useLoad } from '../../../../useLoad';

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
            <Text style={styles.hint}>{p.role === 'admin' ? 'Administrador' : 'Trabajador'} · {p.email}</Text>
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
        </>
      )}
    </Screen>
  );
}

const local = StyleSheet.create({
  top: { alignItems: 'center', gap: 6, marginBottom: 8 },
  empty: { color: '#999' },
  admin: { marginTop: 16 },
});
