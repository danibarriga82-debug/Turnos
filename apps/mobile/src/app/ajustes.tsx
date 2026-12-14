import { useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, Share, StyleSheet, View } from 'react-native';
import { Text } from '../ui';
import { showAlert } from '../alert';
import { api, errorMessage } from '../api';
import { API_URL } from '../config';
import { Screen } from '../Screen';
import { styles } from '../styles';
import { colors, themed } from '../theme';
import { setAppearance, useAppearance, type Appearance } from '../appearance';

/**
 * Ajustes (U7): lo que cambia cómo se ve y se usa la app en este teléfono y
 * en tu cuenta, aparte de los datos del perfil: modo noche y calendario del móvil.
 */
export default function SettingsScreen() {
  return (
    <Screen>
      <AppearancePicker />
      <CalendarFeed />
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

/**
 * Turnos en el calendario del móvil (U6): un enlace secreto de calendario. Al
 * abrirlo, el calendario del teléfono se suscribe y enseña tus turnos de todos
 * tus grupos; cuando cambian, se actualizan solos (puede tardar un rato).
 */
function CalendarFeed() {
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urlOf = (token: string) => `${API_URL}/calendar/${token}.ics`;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const add = () => run(async () => {
    const url = urlOf((await api.calendarFeed()).token);
    setLink(url);
    // En el iPhone, «webcal:» abre Calendario para suscribirse.
    if (Platform.OS === 'ios') await Linking.openURL(url.replace(/^https?:/, 'webcal:'));
  });
  const share = () => run(async () => {
    const url = link ?? urlOf((await api.calendarFeed()).token);
    setLink(url);
    await Share.share({ message: url });
  });
  const reset = () => showAlert('¿Cambiar el enlace del calendario?',
    'El enlace anterior deja de funcionar: los calendarios suscritos con él ya no se actualizan. Después tendrás que añadir el nuevo.',
    [{ text: 'Cancelar', style: 'cancel' },
      { text: 'Cambiar', style: 'destructive', onPress: () => void run(async () => setLink(urlOf((await api.resetCalendarFeed()).token))) }]);

  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.section}>Mis turnos en el calendario del móvil</Text>
      <Text style={styles.hint}>
        Tus turnos y ausencias de todos tus grupos salen en el calendario del teléfono, del mes pasado a un año vista, y se actualizan solos
        cuando cambian (puede tardar un rato). «Libre» y los salientes no se apuntan.
      </Text>
      {Platform.OS === 'ios' && (
        <Pressable style={styles.button} onPress={() => void add()} disabled={busy}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Añadir al calendario del iPhone</Text>}
        </Pressable>
      )}
      {Platform.OS !== 'ios' && !link && (
        <Pressable style={styles.button} onPress={() => void add()} disabled={busy}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Ver el enlace del calendario</Text>}
        </Pressable>
      )}
      {link && Platform.OS !== 'ios' && (
        <>
          <Text selectable style={local.link}>{link}</Text>
          <Text style={styles.hint}>
            En Google Calendar (desde el ordenador): «Otros calendarios» → «+» → «Desde URL», y pega este enlace. En el iPhone, usa el botón de esta pantalla en la app.
          </Text>
        </>
      )}
      {Platform.OS !== 'web' && (
        <Pressable onPress={() => void share()} disabled={busy}><Text style={styles.link}>Compartir el enlace</Text></Pressable>
      )}
      <Pressable onPress={reset} disabled={busy}><Text style={[styles.link, styles.danger]}>Cambiar el enlace</Text></Pressable>
      <Text style={styles.hint}>Quien tenga el enlace ve tus turnos. Si lo has compartido sin querer, cámbialo.</Text>
      {error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const local = themed(() => StyleSheet.create({
  link: { fontSize: 13, color: colors.blue, backgroundColor: colors.soft, padding: 10, borderRadius: 8 },
  tabs: { flexDirection: 'row', backgroundColor: colors.soft, borderRadius: 8, padding: 3, marginTop: 8 },
  tab: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 6 },
  tabActive: { backgroundColor: colors.buttonBg },
  tabText: { fontSize: 14, color: colors.muted },
  tabTextActive: { color: '#fff', fontWeight: '600' },
  tabsHint: { marginTop: 6 },
}));
