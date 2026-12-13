import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, View } from 'react-native';
import { Text, TextInput } from './ui';
import { authClient } from './auth-client';
import { API_URL } from './config';
import { styles } from './styles';
import { Screen } from './Screen';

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

  return (
    <Screen withHeader={false}>
      {/* El icono de la app encima del nombre. */}
      <Image source={require('../assets/icon.png')} style={{ width: 96, height: 96, borderRadius: 22, alignSelf: 'center' }} accessibilityLabel="Icono de Turnos" />
      <Text style={[styles.title, { textAlign: 'center' }]}>Turnos</Text>
      {intro && <Text style={styles.subtitle}>{intro}</Text>}
      <Text style={styles.subtitle}>{mode === 'signIn' ? 'Inicia sesión' : 'Crea tu cuenta'}</Text>

      {mode === 'signUp' && (
        <TextInput style={styles.input} placeholder="Nombre" value={name} onChangeText={setName} autoComplete="name" />
      )}
      <TextInput
        style={styles.input} placeholder="Correo electrónico" value={email} onChangeText={setEmail}
        autoCapitalize="none" autoComplete="email" keyboardType="email-address"
      />
      <TextInput
        style={styles.input} placeholder="Contraseña" value={password} onChangeText={setPassword}
        secureTextEntry autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
      />

      {error && <Text style={styles.error}>{error}</Text>}

      <Pressable style={styles.button} onPress={submit} disabled={busy}>
        {busy ? <ActivityIndicator color="#fff" /> : (
          <Text style={styles.buttonText}>{mode === 'signIn' ? 'Entrar' : 'Crear cuenta'}</Text>
        )}
      </Pressable>

      <Pressable onPress={() => { setMode(mode === 'signIn' ? 'signUp' : 'signIn'); setError(null); }}>
        <Text style={styles.link}>
          {mode === 'signIn' ? '¿No tienes cuenta? Créala' : '¿Ya tienes cuenta? Inicia sesión'}
        </Text>
      </Pressable>

      {mode === 'signIn' && (
        <Pressable onPress={() => router.push('/recuperar')}>
          <Text style={styles.link}>¿Has olvidado la contraseña?</Text>
        </Pressable>
      )}

      <Text style={styles.hint}>Servidor: {API_URL}</Text>
    </Screen>
  );
}
