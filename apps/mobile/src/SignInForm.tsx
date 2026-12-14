import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StatusBar, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text, TextInput } from './ui';
import { authClient } from './auth-client';
import { API_URL } from './config';
import { styles } from './styles';
import { Screen } from './Screen';
import { GradientBox, RosterArt } from './Decor';
import { colors, themed } from './theme';

/** Inicio de sesión y alta con correo y contraseña. */
export function SignInForm({ intro }: { intro?: string }) {
  const [mode, setMode] = useState<'signIn' | 'signUp'>('signIn');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function submit() {
    setBusy(true);
    setError(null);
    const result = mode === 'signIn'
      ? await authClient.signIn.email({ email: email.trim(), password })
      : await authClient.signUp.email({ email: email.trim(), password, name: name.trim() });
    setBusy(false);
    if (result.error) setError(result.error.message ?? 'No se ha podido completar');
  }

  const { width } = useWindowDimensions();
  // En la web, con pantalla ancha, la presentación a la izquierda y el formulario a la derecha.
  const wide = width >= 900;

  const form = (
    <View style={[sign.card, wide && sign.cardWide]}>
      {intro && <Text style={sign.intro}>{intro}</Text>}
      <Text style={sign.cardTitle}>{mode === 'signIn' ? 'Inicia sesión' : 'Crea tu cuenta'}</Text>
      <Text style={styles.hint}>{mode === 'signIn' ? 'Entra con tu correo y tu contraseña.' : 'Solo necesitas tu nombre, tu correo y una contraseña.'}</Text>

      {mode === 'signUp' && (
        <Field label="Nombre">
          <TextInput style={styles.input} placeholder="Tu nombre" value={name} onChangeText={setName} autoComplete="name" />
        </Field>
      )}
      <Field label="Correo electrónico">
        <TextInput
          style={styles.input} placeholder="nombre@correo.com" value={email} onChangeText={setEmail}
          autoCapitalize="none" autoComplete="email" keyboardType="email-address"
        />
      </Field>
      <Field label="Contraseña">
        <TextInput
          style={styles.input} placeholder="Contraseña" value={password} onChangeText={setPassword} onSubmitEditing={submit}
          secureTextEntry autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
        />
      </Field>
      {mode === 'signIn' && (
        <Pressable onPress={() => router.push('/recuperar')} style={sign.forgot}>
          <Text style={sign.forgotText}>¿Has olvidado la contraseña?</Text>
        </Pressable>
      )}

      {error && <Text style={styles.error}>{error}</Text>}

      <Pressable style={({ pressed }) => [styles.button, sign.submit, pressed && sign.pressed]} onPress={submit} disabled={busy}>
        {busy ? <ActivityIndicator color="#fff" /> : (
          <Text style={styles.buttonText}>{mode === 'signIn' ? 'Entrar' : 'Crear cuenta'}</Text>
        )}
      </Pressable>

      <View style={sign.divider} />
      <Pressable onPress={() => { setMode(mode === 'signIn' ? 'signUp' : 'signIn'); setError(null); }}>
        <Text style={sign.switchText}>
          {mode === 'signIn' ? '¿No tienes cuenta? ' : '¿Ya tienes cuenta? '}
          <Text style={sign.switchLink}>{mode === 'signIn' ? 'Créala' : 'Inicia sesión'}</Text>
        </Text>
      </Pressable>
    </View>
  );

  return (
    <GradientBox style={sign.page}>
      {!intro && <StatusBar barStyle="light-content" />}
      <Screen withHeader={!!intro} style={sign.transparent} contentStyle={[sign.content, wide && sign.contentWide]}>
        <View style={[sign.layout, wide && sign.layoutWide]}>
          <View style={[sign.brand, wide && sign.brandWide]}>
            <Image source={require('../assets/icon.png')} style={sign.logo} accessibilityLabel="Icono de Turnos" />
            <Text style={[sign.title, wide && sign.titleWide]}>Turnos</Text>
            <Text style={[sign.tagline, wide && sign.taglineWide]}>Tu cuadrante, siempre a mano.</Text>
            {wide && (
              <>
                <View style={sign.features}>
                  {FEATURES.map((f) => (
                    <View key={f} style={sign.feature}>
                      <View style={sign.tick}><Text style={sign.tickText}>✓</Text></View>
                      <Text style={sign.featureText}>{f}</Text>
                    </View>
                  ))}
                </View>
                <View style={sign.art}><RosterArt cell={26} gap={8} opacity={0.9} /></View>
              </>
            )}
          </View>
          {form}
        </View>
        {__DEV__ && <Text style={sign.server}>Servidor: {API_URL}</Text>}
      </Screen>
    </GradientBox>
  );
}

const FEATURES = [
  'El cuadrante de todo el grupo, en el móvil y en el ordenador',
  'Pide días libres e intercambia turnos sin papeles',
  'Avisos cuando cambia tu turno',
];

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={sign.field}>
      <Text style={sign.label}>{label}</Text>
      {children}
    </View>
  );
}

const sign = themed(() => StyleSheet.create({
  page: { flex: 1 },
  transparent: { backgroundColor: 'transparent' },
  // En la web, sin la hoja blanca de Screen: aquí el fondo es el degradado.
  content: { paddingTop: 40, paddingBottom: 40, flexGrow: 1, justifyContent: 'center',
    ...(Platform.OS === 'web' ? { backgroundColor: 'transparent', borderWidth: 0, borderRadius: 0, marginVertical: 0, boxShadow: 'none' } : null) } as object,
  contentWide: { maxWidth: 1100 },
  layout: { gap: 24 },
  layoutWide: { flexDirection: 'row', alignItems: 'center', gap: 64 },
  brand: { alignItems: 'center', gap: 6 },
  brandWide: { flex: 1, alignItems: 'flex-start', gap: 10 },
  logo: { width: 84, height: 84, borderRadius: 22, borderWidth: 3, borderColor: 'rgba(255,255,255,0.35)' },
  title: { fontSize: 34, fontWeight: '800', color: '#fff', marginTop: 8, letterSpacing: 0.5 },
  titleWide: { fontSize: 52 },
  tagline: { fontSize: 16, color: 'rgba(255,255,255,0.82)' },
  taglineWide: { fontSize: 22 },
  features: { gap: 12, marginTop: 20 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tick: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#ff7a00', alignItems: 'center', justifyContent: 'center' },
  tickText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  featureText: { color: '#fff', fontSize: 17, flexShrink: 1 },
  art: { marginTop: 28 },
  card: {
    backgroundColor: colors.bg, borderRadius: 24, padding: 24, gap: 10, width: '100%', maxWidth: 460, alignSelf: 'center',
    ...Platform.select({
      web: { boxShadow: '0 24px 60px rgba(4,12,40,0.35)' },
      default: { shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 10 },
    }),
  },
  cardWide: { width: 440, padding: 32 },
  intro: { fontSize: 15, color: colors.navy, backgroundColor: colors.blueSoft, padding: 12, borderRadius: 12 },
  cardTitle: { fontSize: 24, fontWeight: '700', color: colors.navy },
  field: { gap: 6, marginTop: 4 },
  label: { fontSize: 14, fontWeight: '600', color: colors.navy },
  forgot: { alignSelf: 'flex-end' },
  forgotText: { color: colors.blue, fontSize: 14 },
  submit: { marginTop: 8, borderRadius: 12, paddingVertical: 16 },
  pressed: { opacity: 0.85 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: 6 },
  switchText: { textAlign: 'center', color: colors.muted, fontSize: 15 },
  switchLink: { color: colors.blue, fontWeight: '700' },
  server: { textAlign: 'center', color: 'rgba(255,255,255,0.5)', fontSize: 12, marginTop: 16 },
}));
