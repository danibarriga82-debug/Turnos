import { Stack, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { api } from '../../../../api';
import { Avatar } from '../../../../Avatar';
import { toSpanishDate } from '../../../../calendar';
import { Screen } from '../../../../Screen';
import { styles } from '../../../../styles';
import { useLoad } from '../../../../useLoad';

/** Perfil de un miembro (U1), para quien lo administra. Lo rellena la propia persona. */
export default function MemberProfileScreen() {
  const { groupId, userId } = useLocalSearchParams<{ groupId: string; userId: string }>();
  const { data: p, error } = useLoad(() => api.memberProfile(groupId, userId), [groupId, userId]);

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
        </>
      )}
    </Screen>
  );
}

const local = StyleSheet.create({
  top: { alignItems: 'center', gap: 6, marginBottom: 8 },
  empty: { color: '#999' },
});
