import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { api, type Me } from './api';
import { authClient } from './auth-client';
import { styles } from './styles';

const ROLE_LABEL = { org_admin: 'Administrador', member: 'Miembro' } as const;

/** Pantalla inicial con sesión: tus organizaciones y alta de una nueva (decisión A3). */
export function HomeScreen() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setMe(await api.me());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function createOrganization() {
    setBusy(true);
    try {
      await api.createOrganization(newName.trim());
      setNewName('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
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
          <View style={styles.row}>
            <Text style={styles.rowTitle}>{item.name}</Text>
            <Text style={styles.hint}>{ROLE_LABEL[item.role]}</Text>
          </View>
        )}
        style={{ flexGrow: 0 }}
      />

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
