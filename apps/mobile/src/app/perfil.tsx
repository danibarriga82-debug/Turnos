import { forgetPushToken } from '../push';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../ui';
import { showAlert } from '../alert';
import { api, errorMessage, type Profile } from '../api';
import { authClient } from '../auth-client';
import { Avatar } from '../Avatar';
import { fromSpanishDate, toSpanishDate } from '../calendar';
import { pickPhoto } from '../photo';
import { Screen } from '../Screen';
import { styles } from '../styles';
import { useLoad } from '../useLoad';
import { colors, themed } from '../theme';
import { setAppearance, useAppearance, type Appearance } from '../appearance';

/**
 * Mi perfil (U1): nombre, foto, puesto, carnet profesional y fecha de
 * ingreso. Solo lo ven la propia persona y quienes la administran.
 */
export default function MyProfileScreen() {
  const { data, error, setError } = useLoad(async () => {
    const profile = await api.profile();
    fill(profile);
    return profile;
  }, []);
  const [photo, setPhoto] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [position, setPosition] = useState('');
  const [badge, setBadge] = useState('');
  const [start, setStart] = useState('');
  const [busy, setBusy] = useState<'save' | 'photo' | 'delete' | null>(null);

  function fill(p: Profile) {
    setPhoto(p.photo);
    setName(p.name);
    setPosition(p.position ?? '');
    setBadge(p.badgeNumber ?? '');
    setStart(p.startDate ? toSpanishDate(p.startDate) : '');
  }

  if (!data && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  async function run(kind: 'save' | 'photo', action: () => Promise<Profile | null>, done?: string) {
    setBusy(kind);
    setError(null);
    try {
      const p = await action();
      if (p && kind === 'photo') setPhoto(p.photo);
      if (p && kind === 'save') fill(p);
      if (p && done) showAlert(done);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  function save() {
    const startDate = start.trim() ? fromSpanishDate(start) : null;
    if (start.trim() && !startDate) return setError('La fecha de ingreso tiene que ser como 01/03/2015');
    if (!name.trim()) return setError('Escribe tu nombre');
    void run('save', () => api.updateProfile({ name: name.trim(), position: position.trim() || null,
      badgeNumber: badge.trim() || null, startDate }), 'Perfil guardado');
  }

  function changePhoto() {
    const choose = () => void run('photo', async () => {
      const image = await pickPhoto();
      return image ? api.setProfilePhoto(image) : null;
    });
    if (!photo) return choose();
    showAlert('Foto de perfil', undefined, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Elegir otra foto', onPress: choose },
      { text: 'Quitar la foto', style: 'destructive', onPress: () => void run('photo', () => api.removeProfilePhoto()) },
    ]);
  }

  /** Borrar la cuenta (A7), tras avisar de lo que se borra y lo que queda. */
  function confirmDelete() {
    showAlert(
      '¿Borrar tu cuenta?',
      'Se borrarán tu nombre, tu correo, tu foto, tu perfil y tus avisos, y saldrás de todos tus grupos. '
        + 'Lo que tenías pendiente (solicitudes e intercambios) se anula.\n\n'
        + 'Tus días en los cuadrantes se quedan para el histórico del grupo, como «Persona eliminada».\n\n'
        + 'No se puede deshacer.',
      [{ text: 'Cancelar', style: 'cancel' }, { text: 'Borrar mi cuenta', style: 'destructive', onPress: () => void remove() }],
    );
  }

  async function remove() {
    setBusy('delete');
    setError(null);
    try {
      await api.deleteAccount();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
      return;
    }
    // La sesión ya no existe en el servidor: se borra también del teléfono y
    // la app vuelve sola a la pantalla de entrar.
    await forgetPushToken();
    await authClient.signOut().catch(() => undefined);
  }

  return (
    <Screen>
      {data && (
        <>
          <Pressable accessibilityRole="button" accessibilityLabel="Cambiar la foto de perfil" style={local.photo} onPress={changePhoto} disabled={busy !== null}>
            <Avatar photo={photo} name={name || data.name} size={112} />
            {busy === 'photo' ? <ActivityIndicator /> : <Text style={styles.link}>{photo ? 'Cambiar la foto' : 'Poner una foto'}</Text>}
          </Pressable>
          <Text style={[styles.hint, local.center]}>{data.email}</Text>

          <Text style={local.label}>Nombre</Text>
          <TextInput style={styles.input} value={name} onChangeText={setName} maxLength={120} autoComplete="name" />

          <Text style={local.label}>Puesto o categoría</Text>
          <TextInput style={styles.input} value={position} onChangeText={setPosition} maxLength={80} placeholder="Por ejemplo: Enfermera, Auxiliar, Agente" />

          <Text style={local.label}>Número de carnet profesional (opcional)</Text>
          <TextInput style={styles.input} value={badge} onChangeText={setBadge} maxLength={40} placeholder="Por ejemplo, la TIP si eres de las FFCCSS" />

          <Text style={local.label}>Fecha de ingreso</Text>
          <TextInput style={styles.input} value={start} onChangeText={setStart} placeholder="dd/mm/aaaa" keyboardType="numbers-and-punctuation" maxLength={10} />
          <Text style={styles.hint}>
            En la empresa o en tu turno. Si solo sabes el año, pon el 1 de enero (01/01/2015). Puede servir para la antigüedad al repartir los días libres.
          </Text>

          <Pressable style={[styles.button, local.save]} onPress={save} disabled={busy !== null}>
            {busy === 'save' ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Guardar</Text>}
          </Pressable>
          <Text style={styles.hint}>Tu perfil solo lo ven tú y los administradores de tus grupos y organizaciones.</Text>

          <AppearancePicker />

          <Pressable style={local.delete} onPress={confirmDelete} disabled={busy !== null} accessibilityRole="button">
            {busy === 'delete' ? <ActivityIndicator /> : <Text style={[styles.link, styles.danger]}>Borrar mi cuenta</Text>}
          </Pressable>
        </>
      )}
      {error && <Text style={styles.error}>{error}</Text>}
    </Screen>
  );
}

const APPEARANCES: { value: Appearance; label: string }[] = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Oscuro' },
  { value: 'system', label: 'Como el teléfono' },
];

/** Modo noche: se guarda en este teléfono, no en la cuenta. */
function AppearancePicker() {
  const { appearance } = useAppearance();
  return (
    <View>
      <Text style={styles.section}>Modo noche</Text>
      <View style={local.tabs}>
        {APPEARANCES.map((a) => (
          <Pressable key={a.value} style={[local.tab, appearance === a.value && local.tabActive]} onPress={() => setAppearance(a.value)}
            accessibilityRole="button" accessibilityState={{ selected: appearance === a.value }}>
            <Text style={[local.tabText, appearance === a.value && local.tabTextActive]}>{a.label}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={[styles.hint, local.tabsHint]}>
        «Oscuro» pone la app con fondo oscuro, más cómoda de noche. «Como el teléfono» cambia sola cuando el teléfono pasa a modo oscuro. Solo cambia en este teléfono.
      </Text>
    </View>
  );
}

const local = themed(() => StyleSheet.create({
  tabs: { flexDirection: 'row', backgroundColor: colors.soft, borderRadius: 8, padding: 3, marginTop: 8 },
  tab: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 6 },
  tabActive: { backgroundColor: colors.buttonBg },
  tabText: { fontSize: 14, color: colors.muted },
  tabTextActive: { color: '#fff', fontWeight: '600' },
  tabsHint: { marginTop: 6 },
  photo: { alignItems: 'center', gap: 4, marginTop: 8 },
  center: { textAlign: 'center' },
  label: { fontSize: 15, fontWeight: '600', marginTop: 8 },
  save: { marginTop: 12 },
  delete: { marginTop: 32 },
}));
