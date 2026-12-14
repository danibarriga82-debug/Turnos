import { forgetPushToken } from '../push';
import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text, TextInput } from '../ui';
import { api, errorMessage } from '../api';
import { authClient } from '../auth-client';
import { styles } from '../styles';
import { ListCard } from '../ListCard';
import { useLoad } from '../useLoad';
import { NotificationBell } from '../NotificationBell';
import { Screen } from '../Screen';
import { Avatar } from '../Avatar';
import { colors, themed } from '../theme';
import { GradientBox, RosterArt } from '../Decor';

const ROLE_LABEL = { org_admin: 'Administrador', member: 'Miembro' } as const;

/** Inicio: tus organizaciones, alta de una nueva (A3) y unirse con un código. */
export default function HomeScreen() {
  const router = useRouter();
  const { data: me, error, setError, reload } = useLoad(() => api.me(), []);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const { width } = useWindowDimensions();
  const wide = width >= 700;
  // El dibujo del cuadrante solo cabe junto al saludo en pantallas anchas.
  const roomy = width >= 560;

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

  const orgs = me?.organizations ?? [];
  return (
    <Screen>
      <Stack.Screen options={{ headerRight: () => <NotificationBell /> }} />

      {/* Cabecera con el degradado de la marca: saludo, fecha y atajos. */}
      <GradientBox style={home.hero}>
        <Pressable accessibilityRole="button" accessibilityLabel="Mi perfil" style={home.me} onPress={() => router.push('/perfil')}>
          {me && <View style={home.ring}><Avatar photo={me.photo} name={me.name} size={58} /></View>}
          <View style={styles.flex}>
            <Text style={home.greeting}>{greeting()}{me ? `, ${firstName(me.name)}` : ''}</Text>
            <Text style={home.date}>{today()}</Text>
          </View>
        </Pressable>
        <View style={home.chips}>
          <Chip label="Mi perfil" onPress={() => router.push('/perfil')} />
          <Chip label="Avisos" onPress={() => router.push('/avisos')} />
          <Chip label="Tengo un código" onPress={() => router.push('/unirse')} />
        </View>
        {roomy && <View style={home.art} pointerEvents="none"><RosterArt cell={12} gap={4} opacity={0.55} /></View>}
      </GradientBox>
      {error && <Text style={styles.error}>{error}</Text>}

      <View style={home.sectionRow}>
        <Text style={[styles.section, home.sectionTitle]}>Tus organizaciones</Text>
        {orgs.length > 0 && <View style={home.count}><Text style={home.countText}>{orgs.length}</Text></View>}
      </View>
      {me && orgs.length === 0 && (
        <View style={home.empty}>
          <RosterArt cell={16} gap={5} />
          <Text style={home.emptyTitle}>Todavía no tienes cuadrante</Text>
          <Text style={[styles.hint, home.centerText]}>
            Si te han pasado un código de invitación, úsalo para entrar en tu grupo. Si organizas los turnos, crea tu organización aquí abajo.
          </Text>
          <Pressable style={[styles.button, home.emptyButton]} onPress={() => router.push('/unirse')}>
            <Text style={styles.buttonText}>Tengo un código de invitación</Text>
          </Pressable>
        </View>
      )}
      <View style={[home.grid, wide && home.gridWide]}>
        {orgs.map((item) => (
          <View key={item.id} style={wide ? home.half : null}>
            <ListCard title={item.name} detail={ROLE_LABEL[item.role]} photo={item.photo ?? null}
              onPress={() => router.push({ pathname: '/org/[orgId]', params: { orgId: item.id, name: item.name } })} />
          </View>
        ))}
      </View>

      <View style={home.create}>
        <Text style={home.createTitle}>Crear una organización</Text>
        <Text style={styles.hint}>Para quien organiza los turnos: una empresa, un servicio, una unidad… Dentro irán los grupos y su cuadrante.</Text>
        <View style={[home.createRow, !wide && home.createColumn]}>
          <TextInput style={[styles.input, home.createInput, wide && styles.flex]} placeholder="Nombre de la organización" value={newName} onChangeText={setNewName} />
          <Pressable style={[styles.button, home.createButton, (!newName.trim()) && home.disabled]} onPress={createOrganization} disabled={busy || !newName.trim()}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Crear</Text>}
          </Pressable>
        </View>
      </View>

      <Pressable onPress={async () => { await forgetPushToken(); await authClient.signOut(); }} style={home.signOut}>
        <Text style={[styles.link, home.signOutText]}>Cerrar sesión</Text>
      </Pressable>
    </Screen>
  );
}

/** Botón de atajo sobre el degradado. */
function Chip({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [home.chip, pressed && home.chipPressed]}>
      <Text style={home.chipText}>{label}</Text>
    </Pressable>
  );
}

function greeting() {
  const hour = new Date().getHours();
  return hour < 6 ? 'Buenas noches' : hour < 14 ? 'Buenos días' : hour < 21 ? 'Buenas tardes' : 'Buenas noches';
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
function today() {
  const d = new Date();
  const day = DAYS[d.getDay()]!;
  return `${day[0]!.toUpperCase()}${day.slice(1)}, ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
}

const home = themed(() => StyleSheet.create({
  hero: { borderRadius: 22, padding: 20, gap: 16, marginBottom: 4 },
  me: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  ring: { borderRadius: 33, padding: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
  greeting: { fontSize: 24, fontWeight: '700', color: '#fff' },
  date: { fontSize: 15, color: 'rgba(255,255,255,0.78)', marginTop: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, zIndex: 1 },
  chip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.28)', ...(Platform.OS === 'web' ? { cursor: 'pointer' } : null) },
  chipPressed: { backgroundColor: 'rgba(255,255,255,0.3)' },
  chipText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  art: { position: 'absolute', right: 16, top: 18 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  sectionTitle: { marginTop: 0 },
  count: { minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blueSoft },
  countText: { color: colors.blue, fontWeight: '700', fontSize: 13 },
  grid: { gap: 10 },
  gridWide: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  half: { width: '48.9%' },
  empty: { alignItems: 'center', gap: 10, padding: 24, borderRadius: 18, backgroundColor: colors.soft, borderWidth: 1, borderColor: colors.border },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: colors.navy, marginTop: 6 },
  emptyButton: { alignSelf: 'stretch', marginTop: 6 },
  centerText: { textAlign: 'center' },
  create: { marginTop: 20, padding: 18, gap: 8, borderRadius: 18, backgroundColor: colors.soft, borderWidth: 1, borderColor: colors.border },
  createTitle: { fontSize: 17, fontWeight: '700', color: colors.navy },
  createRow: { flexDirection: 'row', gap: 10, alignItems: 'stretch', marginTop: 4 },
  createColumn: { flexDirection: 'column' },
  createInput: { backgroundColor: colors.bg },
  createButton: { paddingHorizontal: 28, justifyContent: 'center' },
  disabled: { opacity: 0.5 },
  signOut: { marginTop: 12, marginBottom: 8 },
  signOutText: { color: colors.muted },
}));
