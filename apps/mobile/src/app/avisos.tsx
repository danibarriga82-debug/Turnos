import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui';
import { api, errorMessage, type AppNotification } from '../api';
import { Screen } from '../Screen';
import { styles } from '../styles';
import { useLoad } from '../useLoad';
import { themed, tone } from '../theme';

/** «hace 5 minutos», «ayer», «el 03/12/2026». */
function when(iso: string): string {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'ahora mismo';
  if (minutes < 60) return `hace ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} ${hours === 1 ? 'hora' : 'horas'}`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'ayer';
  if (days < 7) return `hace ${days} días`;
  const d = new Date(iso);
  return `el ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

/**
 * Avisos (N1): solicitudes resueltas, intercambios y cambios en tu cuadrante,
 * de todos tus grupos. Al pulsar uno se marca como leído y se abre.
 */
export default function NotificationsScreen() {
  const router = useRouter();
  const { data, error, setError, reload } = useLoad(() => api.notifications(), []);
  const [busy, setBusy] = useState(false);

  if (!data && !error) return <View style={styles.center}><ActivityIndicator /></View>;

  async function open(n: AppNotification) {
    if (!n.read) void api.readNotifications([n.id]).catch(() => undefined);
    const pathname = `/group/[groupId]/${n.link}` as const;
    router.push({ pathname, params: n.day ? { groupId: n.groupId, day: n.day } : { groupId: n.groupId } });
  }

  async function readAll() {
    setBusy(true);
    try {
      await api.readNotifications();
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      {error && <Text style={styles.error}>{error}</Text>}
      {data && data.items.length === 0 && (
        <Text style={local.empty}>No tienes avisos. Aquí te contaremos cuando resuelvan tus solicitudes, te propongan un intercambio o cambien tu cuadrante.</Text>
      )}
      {data && data.unread > 0 && (
        <Pressable onPress={readAll} disabled={busy}>
          <Text style={[styles.link, local.right]}>{busy ? 'Marcando...' : 'Marcar todos como leídos'}</Text>
        </Pressable>
      )}
      {data?.items.map((n) => (
        <Pressable key={n.id} accessibilityRole="button" onPress={() => void open(n)}
          style={({ pressed }) => [local.item, !n.read && local.unread, pressed && local.pressed]}>
          {!n.read && <View style={local.dot} accessibilityLabel="Sin leer" />}
          <View style={styles.flex}>
            <Text style={local.group}>{n.title} · {when(n.createdAt)}</Text>
            <Text style={[local.body, !n.read && local.bodyUnread]}>{n.body}</Text>
          </View>
          <Text style={local.chevron}>›</Text>
        </Pressable>
      ))}
    </Screen>
  );
}

const local = themed(() => StyleSheet.create({
  empty: { fontSize: 16, color: tone('#555'), textAlign: 'center', marginTop: 24, lineHeight: 22 },
  right: { textAlign: 'right', marginTop: 0 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderWidth: 1, borderColor: tone('#dde5f3'), borderRadius: 12 },
  unread: { backgroundColor: tone('#e8effe'), borderColor: tone('#b9d3fb') },
  pressed: { opacity: 0.7 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: tone('#1a5cf6') },
  group: { fontSize: 13, color: tone('#666') },
  body: { fontSize: 15, color: tone('#333'), marginTop: 2 },
  bodyUnread: { color: tone('#111'), fontWeight: '600' },
  chevron: { fontSize: 22, color: tone('#999') },
}));
