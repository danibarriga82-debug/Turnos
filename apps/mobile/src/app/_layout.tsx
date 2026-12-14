import { usePush } from '../push';
import { colors, modeFrom, setThemeMode, themed, themeMode, tone } from '../theme';
import { GroupTitle } from '../OrgTitle';
import { HeaderActions } from '../HeaderMenu';
import { BrandTitle } from '../Brand';
import { Stack, router, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View, useColorScheme } from 'react-native';
import { useAppearance } from '../appearance';
import { authClient } from '../auth-client';
import { styles } from '../styles';

/**
 * Pantalla principal: al iniciar sesión, la pantalla de inicio de sesión deja
 * de estar disponible y Expo Router lleva a esta (el inicio, con tus
 * organizaciones), en lugar de a la primera que encuentre.
 */
export const unstable_settings = { anchor: 'index' };

// Panel web (H2): la página está en español y el navegador no debe traducirla.
// Sin esto Expo la marca como inglés, el traductor del navegador salta y
// cambia las abreviaturas («Ta», de Tarde, salía como «thank»).
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  document.documentElement.lang = 'es';
  document.documentElement.setAttribute('translate', 'no');
  const meta = document.createElement('meta');
  meta.name = 'google';
  meta.content = 'notranslate';
  document.head.appendChild(meta);
}

/**
 * Navegación de la app. Sin sesión solo se ven «sign-in», «recuperar» y «unirse»
 * (quien abre un enlace de invitación sin cuenta la crea allí mismo).
 */
export default function RootLayout() {
  const { data: session, isPending } = authClient.useSession();
  // Avisos en el móvil (N2).
  usePush(session?.user.id);

  // Modo noche: el elegido en «Mi perfil», o el del teléfono. Al cambiar, toda
  // la app se vuelve a pintar con los colores nuevos (key={mode}) y se vuelve
  // a la pantalla en la que se estaba.
  const { appearance, loaded } = useAppearance();
  const system = useColorScheme();
  const mode = appearance === 'system' ? modeFrom(system) : appearance;
  const changed = mode !== themeMode();
  setThemeMode(mode);
  const pathname = usePathname();
  const returnTo = useRef<string | null>(null);
  if (changed) returnTo.current = pathname;
  useEffect(() => {
    const target = returnTo.current;
    returnTo.current = null;
    if (target && target !== '/') setTimeout(() => router.push(target as never), 0);
  }, [mode]);

  // La rueda de espera solo se ve al abrir la app. Better Auth vuelve a
  // comprobar la sesión cada vez que la app vuelve a primer plano (por ejemplo,
  // al volver de Gmail con el código) y, sin sesión, la marca otra vez como
  // «cargando». Si entonces quitáramos la navegación, se perdería la pantalla
  // en la que estaba la persona.
  const [loadedOnce, setLoadedOnce] = useState(false);
  useEffect(() => {
    if (!isPending) setLoadedOnce(true);
  }, [isPending]);

  if ((!loadedOnce && isPending) || !loaded) {
    return <View style={styles.center}><ActivityIndicator /></View>;
  }

  return (
    <View key={mode} style={styles.screen}>
      <Stack screenOptions={({ route }) => {
        // En las pantallas de un grupo, la foto de su organización en la cabecera (U2).
        const groupId = (route.params as { groupId?: string } | undefined)?.groupId;
        return {
          headerBackTitle: 'Atrás',
          // Cabecera blanca con la línea naranja del icono (opción B).
          headerTintColor: colors.navy,
          headerTitleStyle: { color: colors.navy, fontWeight: '600' },
          headerShadowVisible: false,
          headerBackground: () => <View style={header.background} />,
          contentStyle: { backgroundColor: colors.bg },
          // Campana y menú de tres rayas en todas las pantallas con sesión (U7).
          ...(session ? { headerRight: () => <HeaderActions groupId={groupId} /> } : null),
          ...(groupId ? { headerTitle: ({ children }: { children: string }) => <GroupTitle groupId={groupId}>{children}</GroupTitle> } : null),
        };
      }}>
        <Stack.Protected guard={!!session}>
          <Stack.Screen name="index" options={{ title: 'Turnia', headerTitle: () => <BrandTitle /> }} />
          <Stack.Screen name="avisos" options={{ title: 'Avisos' }} />
          <Stack.Screen name="perfil" options={{ title: 'Mi perfil' }} />
          <Stack.Screen name="ajustes" options={{ title: 'Ajustes' }} />
          <Stack.Screen name="group/[groupId]/persona/[userId]" options={{ title: 'Perfil' }} />
          <Stack.Screen name="org/[orgId]" options={{ title: 'Organización' }} />
          <Stack.Screen name="group/[groupId]/index" options={{ title: 'Grupo' }} />
          <Stack.Screen name="group/[groupId]/invite" options={{ title: 'Invitar' }} />
          <Stack.Screen name="group/[groupId]/requests" options={{ title: 'Solicitudes para entrar' }} />
          <Stack.Screen name="group/[groupId]/members" options={{ title: 'Miembros' }} />
          {/* Volver atrás solo desde el borde izquierdo: deslizar sobre el calendario cambia de mes (C6). */}
          <Stack.Screen name="group/[groupId]/cuadrante" options={{ title: 'Cuadrante', fullScreenGestureEnabled: false }} />
          <Stack.Screen name="group/[groupId]/ciclos/index" options={{ title: 'Ciclos' }} />
          <Stack.Screen name="group/[groupId]/ciclos/[patternId]" options={{ title: 'Ciclo' }} />
          <Stack.Screen name="group/[groupId]/ciclos/aplicar" options={{ title: 'Aplicar ciclo' }} />
          <Stack.Screen name="group/[groupId]/turnos/index" options={{ title: 'Turnos y ausencias' }} />
          <Stack.Screen name="group/[groupId]/turnos/[typeId]" options={{ title: 'Turno o ausencia' }} />
          <Stack.Screen name="group/[groupId]/festivos" options={{ title: 'Festivos' }} />
          <Stack.Screen name="group/[groupId]/solicitudes/index" options={{ title: 'Solicitudes' }} />
          <Stack.Screen name="group/[groupId]/intercambios/index" options={{ title: 'Intercambios de turno' }} />
          <Stack.Screen name="group/[groupId]/intercambios/nuevo" options={{ title: 'Proponer un intercambio' }} />
          <Stack.Screen name="group/[groupId]/historico" options={{ title: 'Histórico' }} />
          <Stack.Screen name="group/[groupId]/comparativa" options={{ title: 'Comparar empleados' }} />
          <Stack.Screen name="group/[groupId]/funciones" options={{ title: 'Funciones del grupo' }} />
          <Stack.Screen name="group/[groupId]/saldos" options={{ title: 'Saldos de días' }} />
          <Stack.Screen name="group/[groupId]/resumen/[userId]" options={{ title: 'Histórico' }} />
          <Stack.Screen name="group/[groupId]/solicitudes/nueva" options={{ title: 'Pedir' }} />
          <Stack.Screen name="group/[groupId]/solicitudes/normas" options={{ title: 'Normas para librar' }} />
        </Stack.Protected>
        <Stack.Protected guard={!session}>
          <Stack.Screen name="sign-in" options={{ headerShown: false }} />
          <Stack.Screen name="recuperar" options={{ title: 'Recuperar la contraseña' }} />
        </Stack.Protected>
        <Stack.Screen name="unirse" options={{ title: 'Unirse a un grupo' }} />
      </Stack>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
    </View>
  );
}

const header = themed(() => StyleSheet.create({
  background: { flex: 1, backgroundColor: tone('#fff'), borderBottomWidth: 3, borderBottomColor: colors.orange },
}));
