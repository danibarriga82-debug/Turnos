import { forgetPushToken } from '../push';
import { Link, Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../ui';
import { api, errorMessage } from '../api';
import { authClient } from '../auth-client';
import { styles } from '../styles';
import { ListCard } from '../ListCard';
import { useLoad } from '../useLoad';
import { NotificationBell } from '../NotificationBell';
import { Screen } from '../Screen';
import { Avatar } from '../Avatar';
import { themed } from '../theme';

const ROLE_LABEL = { org_admin: 'Administrador', member: 'Miembro' } as const;

/** Inicio: tus organizaciones, alta de una nueva (A3) y unirse con un código. */
export default function HomeScreen() {
  const router = useRouter();
  const { data: me, error, setError, reload } = useLoad(() => api.me(), []);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);

  async function createOrganization() {
    setBusy(true);
    try {
      await api.createOrganization(newName.trim());
      setNewName('');
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!me && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  return (
    <Screen>
      <Stack.Screen options={{ headerRight: () => <NotificationBell /> }} />
      {/* Mi perfil (U1): la foto y el saludo llevan a editarlo. */}
      <Pressable accessibilityRole="button" accessibilityLabel="Mi perfil" style={home.me}
        onPress={() => router.push('/perfil')}>
        {me && <Avatar photo={me.photo} name={me.name} size={56} />}
        <View style={styles.flex}>
          <Text style={styles.title}>Hola{me ? `, ${me.name}` : ''}</Text>
          <Text style={[styles.link, home.left]}>Mi perfil ›</Text>
        </View>
      </Pressable>
      {error && <Text style={styles.error}>{error}</Text>}

      <Text style={styles.section}>Tus organizaciones</Text>
      {me?.organizations.length === 0 && <Text style={styles.hint}>Aún no perteneces a ninguna organización.</Text>}
      {me?.organizations.map((item) => (
        <ListCard key={item.id} title={item.name} detail={ROLE_LABEL[item.role]} photo={item.photo ?? null}
          onPress={() => router.push({ pathname: '/org/[orgId]', params: { orgId: item.id, name: item.name } })} />
      ))}

      <Link href="/unirse" style={styles.link}>Tengo un código de invitación</Link>

      <Text style={styles.section}>Crear una organización</Text>
      <TextInput style={styles.input} placeholder="Nombre de la organización" value={newName} onChangeText={setNewName} />
      <Pressable style={styles.button} onPress={createOrganization} disabled={busy || !newName.trim()}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Crear</Text>}
      </Pressable>

      <Pressable onPress={async () => { await forgetPushToken(); await authClient.signOut(); }}>
        <Text style={styles.link}>Cerrar sesión</Text>
      </Pressable>
    </Screen>
  );
}

const home = themed(() => StyleSheet.create({
  left: { textAlign: 'left', marginTop: 2 },
  me: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 8 },
}));
