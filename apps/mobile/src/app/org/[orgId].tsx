import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { api, errorMessage } from '../../api';
import { styles } from '../../styles';
import { useLoad } from '../../useLoad';

/** Grupos de una organización. Solo su administrador crea grupos. */
export default function OrganizationScreen() {
  const { orgId, name } = useLocalSearchParams<{ orgId: string; name?: string }>();
  const router = useRouter();
  const { data, error, setError, reload } = useLoad(async () => {
    const [me, groups] = await Promise.all([api.me(), api.groups(orgId)]);
    return { isAdmin: me.organizations.some((o) => o.id === orgId && o.role === 'org_admin'), groups };
  }, [orgId]);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);

  async function createGroup() {
    setBusy(true);
    try {
      await api.createGroup(orgId, newName.trim());
      setNewName('');
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: name ?? 'Organización' }} />
      {error && <Text style={styles.error}>{error}</Text>}
      {!data && !error && <ActivityIndicator />}

      <Text style={styles.section}>Grupos</Text>
      <FlatList
        data={data?.groups ?? []}
        keyExtractor={(g) => g.id}
        ListEmptyComponent={data ? <Text style={styles.hint}>Todavía no hay grupos.</Text> : undefined}
        renderItem={({ item }) => (
          <Pressable style={styles.row} onPress={() => router.push({ pathname: '/group/[groupId]', params: { groupId: item.id } })}>
            <Text style={styles.rowTitle}>{item.name}</Text>
          </Pressable>
        )}
        style={{ flexGrow: 0 }}
      />

      {data?.isAdmin && (
        <>
          <Text style={styles.section}>Crear un grupo</Text>
          <TextInput style={styles.input} placeholder="Nombre del grupo" value={newName} onChangeText={setNewName} />
          <Pressable style={styles.button} onPress={createGroup} disabled={busy || !newName.trim()}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Crear grupo</Text>}
          </Pressable>
        </>
      )}
    </View>
  );
}
