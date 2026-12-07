import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { api, errorMessage } from '../api';
import { authClient } from '../auth-client';
import { styles } from '../styles';
import { useLoad } from '../useLoad';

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
    <View style={styles.screen}>
      <Text style={styles.title}>Hola{me ? `, ${me.name}` : ''}</Text>
      {me && <Text style={styles.subtitle}>{me.email}</Text>}
      {error && <Text style={styles.error}>{error}</Text>}

      <Text style={styles.section}>Tus organizaciones</Text>
      <FlatList
        data={me?.organizations ?? []}
        keyExtractor={(o) => o.id}
        ListEmptyComponent={<Text style={styles.hint}>Aún no perteneces a ninguna organización.</Text>}
        renderItem={({ item }) => (
          <Pressable style={styles.row} onPress={() => router.push({ pathname: '/org/[orgId]', params: { orgId: item.id, name: item.name } })}>
            <Text style={styles.rowTitle}>{item.name}</Text>
            <Text style={styles.hint}>{ROLE_LABEL[item.role]}</Text>
          </Pressable>
        )}
        style={{ flexGrow: 0 }}
      />

      <Link href="/unirse" style={styles.link}>Tengo un código de invitación</Link>

      <Text style={styles.section}>Crear una organización</Text>
      <TextInput style={styles.input} placeholder="Nombre de la organización" value={newName} onChangeText={setNewName} />
      <Pressable style={styles.button} onPress={createOrganization} disabled={busy || !newName.trim()}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Crear</Text>}
      </Pressable>

      <Pressable onPress={() => authClient.signOut()}>
        <Text style={styles.link}>Cerrar sesión</Text>
      </Pressable>
    </View>
  );
}
