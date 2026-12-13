import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Text, TextInput } from '../ui';
import { authClient } from '../auth-client';
import { styles } from '../styles';
import { Screen } from '../Screen';

/** Mensajes de Better Auth (en inglés) traducidos para la persona. */
const MESSAGES: Record<string, string> = {
  INVALID_OTP: 'El código no es correcto',
  OTP_EXPIRED: 'El código ha caducado. Pide otro',
  TOO_MANY_ATTEMPTS: 'Demasiados intentos con este código. Pide otro',
  PASSWORD_TOO_SHORT: 'La contraseña debe tener al menos 8 caracteres',
  PASSWORD_TOO_LONG: 'La contraseña no puede tener más de 128 caracteres',
  INVALID_EMAIL: 'El correo no es válido',
};

function message(error: { code?: string; message?: string }): string {
  return (error.code && MESSAGES[error.code]) || 'No se ha podido completar. Inténtalo de nuevo';
}

/**
 * ¿Has olvidado la contraseña? (S4)
 * 1. Escribe tu correo y te llega un código de 6 cifras.
 * 2. Escribe el código y la nueva contraseña.
 */
export default function RecoverScreen() {
  const router = useRouter();
  const [step, setStep] = useState<'email' | 'code' | 'done'>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function sendCode() {
    setBusy(true);
    setError(null);
    const result = await authClient.emailOtp.requestPasswordReset({ email: email.trim() });
    setBusy(false);
    if (result.error) setError(message(result.error));
    else setStep('code');
  }

  async function changePassword() {
    setBusy(true);
    setError(null);
    const result = await authClient.emailOtp.resetPassword({ email: email.trim(), otp: otp.trim(), password });
    setBusy(false);
    if (result.error) setError(message(result.error));
    else setStep('done');
  }

  return (
    <Screen>
      {step === 'email' && (
        <>
          <Text style={styles.subtitle}>Escribe el correo de tu cuenta y te enviaremos un código.</Text>
          <TextInput
            style={styles.input} placeholder="Correo electrónico" value={email} onChangeText={setEmail}
            autoCapitalize="none" autoComplete="email" keyboardType="email-address"
          />
          {error && <Text style={styles.error}>{error}</Text>}
          <Pressable style={styles.button} onPress={sendCode} disabled={busy || !email.trim()}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Enviar código</Text>}
          </Pressable>
          {/* Si ya llegó un código (p. ej. la app se cerró al ir a mirarlo), se usa sin pedir otro. */}
          <Pressable onPress={() => { setError(null); setStep('code'); }} disabled={!email.trim()}>
            <Text style={[styles.link, !email.trim() && styles.hint]}>Ya tengo un código</Text>
          </Pressable>
        </>
      )}

      {step === 'code' && (
        <>
          <Text style={styles.subtitle}>
            Si {email.trim()} tiene cuenta, le hemos enviado un código de 6 cifras. Caduca en 10 minutos.
          </Text>
          <TextInput
            style={styles.input} placeholder="Código" value={otp} onChangeText={setOtp}
            keyboardType="number-pad" autoComplete="one-time-code" maxLength={6}
          />
          <TextInput
            style={styles.input} placeholder="Nueva contraseña (8 caracteres o más)" value={password}
            onChangeText={setPassword} secureTextEntry autoComplete="new-password"
          />
          {error && <Text style={styles.error}>{error}</Text>}
          <Pressable style={styles.button} onPress={changePassword} disabled={busy || otp.trim().length !== 6 || !password}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Cambiar contraseña</Text>}
          </Pressable>
          <Pressable onPress={() => { setStep('email'); setOtp(''); setError(null); }}>
            <Text style={styles.link}>No me ha llegado: pedir otro código</Text>
          </Pressable>
        </>
      )}

      {step === 'done' && (
        <>
          <Text style={styles.subtitle}>
            Contraseña cambiada. Por seguridad, se han cerrado las sesiones abiertas en otros teléfonos.
          </Text>
          <Pressable style={styles.button} onPress={() => router.back()}>
            <Text style={styles.buttonText}>Iniciar sesión</Text>
          </Pressable>
        </>
      )}
    </Screen>
  );
}
