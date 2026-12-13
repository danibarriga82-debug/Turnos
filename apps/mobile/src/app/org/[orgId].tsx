import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';
import { Text, TextInput } from '../../ui';
import { Avatar } from '../../Avatar';
import { forgetOrganizationPhotos, OrgTitle } from '../../OrgTitle';
import { pickPhoto } from '../../photo';
import { showAlert } from '../../alert';
import { api, errorMessage } from '../../api';
import { styles } from '../../styles';
import { ListCard } from '../../ListCard';
import { useLoad } from '../../useLoad';
import { Screen } from '../../Screen';
import { themed } from '../../theme';

/** Grupos de una organización. Solo su administrador crea grupos. */
export default function OrganizationScreen() {
  const { orgId, name } = useLocalSearchParams<{ orgId: string; name?: string }>();
  const router = useRouter();
  const { data, error, setError, reload } = useLoad(async () => {
    const [me, groups] = await Promise.all([api.me(), api.groups(orgId)]);
    const org = me.organizations.find((o) => o.id === orgId);
    return { isAdmin: org?.role === 'org_admin', photo: org?.photo ?? null, orgName: org?.name ?? name ?? '', groups };
  }, [orgId]);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);

  /** Borrar la organización (A6), tras avisar de que no se puede deshacer. */
  function confirmDelete() {
    const groups = data?.groups.length ?? 0;
    const what = groups === 0 ? '' : groups === 1 ? ' y su grupo' : ` y sus ${groups} grupos`;
    showAlert(
      `¿Borrar la organización «${name ?? ''}»${what}?`,
      'Se borrará todo: sus grupos con sus cuadrantes, turnos y ausencias, ciclos, festivos e invitaciones. Sus miembros dejarán de verla.\n\nNo se puede deshacer.',
      [{ text: 'Cancelar', style: 'cancel' }, { text: 'Borrar la organización', style: 'destructive', onPress: () => void remove() }],
    );
  }

  async function remove() {
    setBusy(true);
    try {
      await api.deleteOrganization(orgId);
      router.back(); // vuelve al inicio, que se recarga solo
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  /** Foto de la organización (U2): solo su administrador. */
  function changePhoto() {
    const run = async (action: () => Promise<unknown>) => {
      setBusy(true);
      try {
        await action();
        forgetOrganizationPhotos();
        await reload();
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setBusy(false);
      }
    };
    const choose = () => void run(async () => {
      const image = await pickPhoto();
      if (image) await api.setOrganizationPhoto(orgId, image);
    });
    if (!data?.photo) return choose();
    showAlert('Foto de la organización', 'La ven todos sus miembros.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Elegir otra foto', onPress: choose },
      { text: 'Quitar la foto', style: 'destructive', onPress: () => void run(() => api.removeOrganizationPhoto(orgId)) },
    ]);
  }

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
    <Screen>
      <Stack.Screen options={{ title: name ?? 'Organización',
        headerTitle: ({ children }) => <OrgTitle photo={data?.photo}>{children}</OrgTitle> }} />
      {data && (data.photo || data.isAdmin) && (
        <Pressable style={local.photo} disabled={!data.isAdmin || busy} onPress={changePhoto}
          accessibilityRole={data.isAdmin ? 'button' : undefined} accessibilityLabel="Foto de la organización">
          <Avatar photo={data.photo} name={data.orgName} size={96} />
          {data.isAdmin && <Text style={styles.link}>{data.photo ? 'Cambiar la foto de la organización' : 'Poner una foto a la organización'}</Text>}
        </Pressable>
      )}
      {error && <Text style={styles.error}>{error}</Text>}
      {!data && !error && <ActivityIndicator />}

      <Text style={styles.section}>Grupos</Text>
      {data?.groups.length === 0 && <Text style={styles.hint}>Todavía no hay grupos.</Text>}
      {data?.groups.map((item) => (
        <ListCard key={item.id} title={item.name} onPress={() => router.push({ pathname: '/group/[groupId]', params: { groupId: item.id } })} />
      ))}

      {data?.isAdmin && (
        <>
          <Text style={styles.section}>Crear un grupo</Text>
          <TextInput style={styles.input} placeholder="Nombre del grupo" value={newName} onChangeText={setNewName} />
          <Pressable style={styles.button} onPress={createGroup} disabled={busy || !newName.trim()}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Crear grupo</Text>}
          </Pressable>
          <Pressable style={{ marginTop: 32 }} onPress={confirmDelete} disabled={busy} accessibilityRole="button">
            <Text style={[styles.link, styles.danger]}>Borrar la organización</Text>
          </Pressable>
        </>
      )}
    </Screen>
  );
}

const local = themed(() => StyleSheet.create({
  photo: { alignItems: 'center', gap: 4 },
}));
