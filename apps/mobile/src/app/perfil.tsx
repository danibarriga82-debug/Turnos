import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { showAlert } from '../alert';
import { api, errorMessage, type Profile } from '../api';
import { Avatar } from '../Avatar';
import { fromSpanishDate, toSpanishDate } from '../calendar';
import { pickPhoto } from '../photo';
import { Screen } from '../Screen';
import { styles } from '../styles';
import { useLoad } from '../useLoad';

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
  const [busy, setBusy] = useState<'save' | 'photo' | null>(null);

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
        </>
      )}
      {error && <Text style={styles.error}>{error}</Text>}
    </Screen>
  );
}

const local = StyleSheet.create({
  photo: { alignItems: 'center', gap: 4, marginTop: 8 },
  center: { textAlign: 'center' },
  label: { fontSize: 15, fontWeight: '600', marginTop: 8 },
  save: { marginTop: 12 },
});
