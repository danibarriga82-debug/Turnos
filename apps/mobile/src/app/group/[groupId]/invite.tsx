import * as Linking from 'expo-linking';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Share, View } from 'react-native';
import { Text } from '../../../ui';
import { showAlert } from '../../../alert';
import QRCode from 'react-native-qrcode-svg';
import { api, errorMessage } from '../../../api';
import { API_URL } from '../../../config';
import { styles } from '../../../styles';
import { useLoad } from '../../../useLoad';
import { Screen } from '../../../Screen';

/**
 * Enlace de invitación del grupo (I5): un QR y un enlace para compartir.
 * Quien lo usa queda pendiente hasta que un administrador lo apruebe (I4).
 */
export default function InviteScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const { data, error, setError, reload } = useLoad(async () => {
    const [group, invitation] = await Promise.all([api.group(groupId), api.invitation(groupId)]);
    return { group, invitation };
  }, [groupId]);
  const [busy, setBusy] = useState(false);

  // Con el servidor en internet, el enlace abre la versión web: sirve a cualquiera,
  // tenga o no la app. Con la API en este ordenador, abre la app (exp:// o turnos://).
  const link = !data ? ''
    : API_URL.startsWith('https://') ? `${API_URL}/unirse?codigo=${encodeURIComponent(data.invitation.token)}`
      : Linking.createURL('unirse', { queryParams: { codigo: data.invitation.token } });

  function share() {
    if (!data) return;
    const message = `Te invito al grupo «${data.group.name}» en Turnia.\nAbre este enlace: ${link}\nO escribe este código en la app: ${data.invitation.token}`;
    // Panel web (H2): en el ordenador casi nunca se puede «compartir»; se copia el mensaje.
    if (Platform.OS === 'web' && typeof navigator.share !== 'function') {
      navigator.clipboard.writeText(message).then(
        () => showAlert('Copiado', 'El mensaje con el enlace está copiado: pégalo en WhatsApp, en un correo...'),
        () => showAlert('No se ha podido copiar', message),
      );
      return;
    }
    void Share.share({ message });
  }

  function confirmRevoke() {
    showAlert('Desactivar el enlace', 'El enlace y el QR actuales dejarán de funcionar. Se creará uno nuevo.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Desactivar', style: 'destructive', onPress: revoke },
    ]);
  }

  async function revoke() {
    setBusy(true);
    try {
      await api.revokeInvitation(groupId);
      await reload(); // pide el enlace otra vez: será uno nuevo (I6)
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!data && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  return (
    <Screen>
      {error && <Text style={styles.error}>{error}</Text>}
      {data && (
        <>
          <Text style={styles.subtitle}>Comparte este QR o el enlace para invitar a «{data.group.name}».</Text>
          <View style={styles.qr}>
            <QRCode value={link} size={220} />
          </View>
          <Text style={styles.hint}>Código: {data.invitation.token}</Text>
          <Text style={styles.hint}>Quien entre quedará pendiente hasta que un administrador lo apruebe.</Text>
          <Pressable style={styles.button} onPress={share}>
            <Text style={styles.buttonText}>Compartir enlace</Text>
          </Pressable>
          {data.group.permissions.revokeInvitation && (
            <Pressable onPress={confirmRevoke} disabled={busy}>
              <Text style={[styles.link, styles.danger]}>Desactivar este enlace</Text>
            </Pressable>
          )}
        </>
      )}
    </Screen>
  );
}
