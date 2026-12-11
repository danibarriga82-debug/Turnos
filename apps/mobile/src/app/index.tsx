import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { api, errorMessage } from '../api';
import { authClient } from '../auth-client';
import { styles } from '../styles';
import { ListCard } from '../ListCard';
import { useLoad } from '../useLoad';
import { Screen } from '../Screen';

const ROLE_LABEL = { org_admin: 'Administrador', member: 'Miembro' } as const;

/** Inicio: tus organizaciones, alta de una nueva (A3) y unirse con un código. */
export default function HomeScreen() {
  const router = useRouter();
  const { data: me, error, setError, reload } = useLoad(() => api.me(), []);
  // Si fallan los avisos, la pantalla de inicio se ve igual.
  const { data: notifications } = useLoad(() => api.notifications().catch(() => null), []);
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
      <Text style={styles.title}>Hola{me ? `, ${me.name}` : ''}</Text>
      {me && <Text style={styles.subtitle}>{me.email}</Text>}
      {error && <Text style={styles.error}>{error}</Text>}

      <ListCard title={notifications?.unread ? `Avisos · ${notifications.unread} sin leer` : 'Avisos'}
        detail={notifications?.items[0] && !notifications.items[0].read ? notifications.items[0].body : undefined}
        onPress={() => router.push('/avisos')} />

      <Text style={styles.section}>Tus organizaciones</Text>
      {me?.organizations.length === 0 && <Text style={styles.hint}>Aún no perteneces a ninguna organización.</Text>}
      {me?.organizations.map((item) => (
        <ListCard key={item.id} title={item.name} detail={ROLE_LABEL[item.role]}
          onPress={() => router.push({ pathname: '/org/[orgId]', params: { orgId: item.id, name: item.name } })} />
      ))}

      <Link href="/unirse" style={styles.link}>Tengo un código de invitación</Link>

      <Text style={styles.section}>Crear una organización</Text>
      <TextInput style={styles.input} placeholder="Nombre de la organización" value={newName} onChangeText={setNewName} />
      <Pressable style={styles.button} onPress={createOrganization} disabled={busy || !newName.trim()}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Crear</Text>}
      </Pressable>

      <Pressable onPress={() => authClient.signOut()}>
        <Text style={styles.link}>Cerrar sesión</Text>
      </Pressable>
    </Screen>
  );
}
