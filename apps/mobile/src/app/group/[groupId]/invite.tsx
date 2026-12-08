import * as Linking from 'expo-linking';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Share, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { api, errorMessage } from '../../../api';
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

  // En Expo Go el enlace empieza por exp://; en la app publicada, por turnos://
  const link = data ? Linking.createURL('unirse', { queryParams: { codigo: data.invitation.token } }) : '';

  function share() {
    if (!data) return;
    void Share.share({
      message: `Te invito al grupo «${data.group.name}» en Turnos.\nAbre este enlace: ${link}\nO escribe este código en la app: ${data.invitation.token}`,
    });
  }

  function confirmRevoke() {
    Alert.alert('Desactivar el enlace', 'El enlace y el QR actuales dejarán de funcionar. Se creará uno nuevo.', [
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
