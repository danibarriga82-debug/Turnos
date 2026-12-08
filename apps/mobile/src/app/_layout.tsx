import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { authClient } from '../auth-client';
import { styles } from '../styles';

/**
 * Navegación de la app. Sin sesión solo se ven «sign-in», «recuperar» y «unirse»
 * (quien abre un enlace de invitación sin cuenta la crea allí mismo).
 */
export default function RootLayout() {
  const { data: session, isPending } = authClient.useSession();

  if (isPending) {
    return <View style={styles.center}><ActivityIndicator /></View>;
  }

  return (
    <>
      <Stack screenOptions={{ headerBackTitle: 'Atrás' }}>
        <Stack.Protected guard={!!session}>
          <Stack.Screen name="index" options={{ title: 'Turnos' }} />
          <Stack.Screen name="org/[orgId]" options={{ title: 'Organización' }} />
          <Stack.Screen name="group/[groupId]/index" options={{ title: 'Grupo' }} />
          <Stack.Screen name="group/[groupId]/invite" options={{ title: 'Invitar' }} />
          <Stack.Screen name="group/[groupId]/requests" options={{ title: 'Solicitudes' }} />
          <Stack.Screen name="group/[groupId]/members" options={{ title: 'Miembros' }} />
        </Stack.Protected>
        <Stack.Protected guard={!session}>
          <Stack.Screen name="sign-in" options={{ headerShown: false }} />
          <Stack.Screen name="recuperar" options={{ title: 'Recuperar la contraseña' }} />
        </Stack.Protected>
        <Stack.Screen name="unirse" options={{ title: 'Unirse a un grupo' }} />
      </Stack>
      <StatusBar style="auto" />
    </>
  );
}
