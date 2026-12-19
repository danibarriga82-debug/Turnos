import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Text, TextInput } from '../ui';
import { api, errorMessage, type InvitationPreview } from '../api';
import { authClient } from '../auth-client';
import { SignInForm } from '../SignInForm';
import { styles } from '../styles';
import { Screen } from '../Screen';

/**
 * Unirse a un grupo con un enlace (turnos://unirse?codigo=...) o escribiendo
 * el código. Sin cuenta, primero se entra o se crea allí mismo. Después se
 * pide entrar y queda pendiente de aprobación (I4).
 */
export default function JoinScreen() {
  const params = useLocalSearchParams<{ codigo?: string }>();
  const router = useRouter();
  const { data: session } = authClient.useSession();
  const [code, setCode] = useState(params.codigo ?? '');
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function look(token: string) {
    setBusy(true);
    setError(null);
    try {
      setPreview(await api.previewInvitation(token.trim()));
    } catch (e) {
      setPreview(null);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  // Si se llega con un enlace, se consulta en cuanto hay sesión.
  useEffect(() => {
    if (session && params.codigo) void look(params.codigo);
  }, [session, params.codigo]);

  async function join() {
    setBusy(true);
    try {
      await api.joinWithInvitation(code.trim());
      setSent(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!session) {
    // En la web, sin sesión, la página principal acaba aquí: sin código, a iniciar sesión.
    if (!params.codigo) return <Redirect href="/sign-in" />;
    return <SignInForm intro="Para unirte a un grupo, entra o crea tu cuenta." />;
  }

  return (
    <Screen>
      {!preview && (
        <>
          <Text style={styles.subtitle}>Escribe el código que te han pasado o abre el enlace de invitación.</Text>
          <TextInput style={styles.input} placeholder="Código de invitación" value={code} onChangeText={setCode} autoCapitalize="none" />
          <Pressable style={styles.button} onPress={() => look(code)} disabled={busy || !code.trim()}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Buscar</Text>}
          </Pressable>
          <Pressable onPress={() => router.replace('/')}>
            <Text style={styles.link}>No tengo código: ir al inicio (allí puedes crear tu organización)</Text>
          </Pressable>
        </>
      )}

      {error && <Text style={styles.error}>{error}</Text>}

      {preview && (
        <>
          <Text style={styles.title}>{preview.groupName}</Text>
          <Text style={styles.subtitle}>{preview.organizationName}</Text>
          {preview.alreadyMember ? (
            <Text style={styles.hint}>Ya perteneces a este grupo.</Text>
          ) : sent || preview.requestPending ? (
            <Text style={styles.hint}>Solicitud enviada. Un administrador del grupo tiene que aprobarla.</Text>
          ) : (
            <Pressable style={styles.button} onPress={join} disabled={busy}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Pedir entrar</Text>}
            </Pressable>
          )}
          <Pressable onPress={() => router.replace('/')}>
            <Text style={styles.link}>Volver al inicio</Text>
          </Pressable>
        </>
      )}
    </Screen>
  );
}
