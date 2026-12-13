import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './ui';
import { api } from './api';
import { themed, tone } from './theme';

/** Cada cuánto se miran los avisos nuevos con la pantalla abierta. */
const EVERY_MS = 60_000;

/**
 * Campana de avisos (N1) para la cabecera: gris sin avisos; roja y con el
 * número de avisos sin leer si los hay. Al pulsarla se abre la lista.
 */
export function NotificationBell() {
  const router = useRouter();
  const [unread, setUnread] = useState(0);

  const refresh = useCallback(() => {
    api.notifications().then((n) => setUnread(n.unread)).catch(() => undefined);
  }, []);

  useFocusEffect(refresh);
  useEffect(() => {
    const timer = setInterval(refresh, EVERY_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const label = unread === 0 ? 'Avisos' : `Avisos: ${unread} sin leer`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={10}
      onPress={() => router.push('/avisos')} style={({ pressed }) => [bell.box, pressed && bell.pressed]}>
      <Ionicons name={unread > 0 ? 'notifications' : 'notifications-outline'} size={26} color={unread > 0 ? tone('#d32f2f') : tone('#0a1a4f')} />
      {unread > 0 && (
        <View style={bell.badge}>
          <Text style={bell.count}>{unread > 99 ? '99+' : unread}</Text>
        </View>
      )}
    </Pressable>
  );
}

const bell = themed(() => StyleSheet.create({
  box: { paddingHorizontal: 8, paddingVertical: 4 },
  pressed: { opacity: 0.6 },
  badge: {
    position: 'absolute', top: -2, right: 0, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4,
    backgroundColor: tone('#d32f2f'), alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: tone('#fff'),
  },
  count: { color: '#fff', fontSize: 11, fontWeight: '700' },
}));
