import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { api } from './api';
import { prefs } from './prefs';

/**
 * Avisos en el móvil (N2): al entrar, se pide permiso y se manda a la API la
 * dirección de este móvil; al tocar un aviso, se abre la pantalla que toca.
 * Necesita el proyecto de Expo (EAS): sin él, no hace nada.
 */
const TOKEN_KEY = 'push-token';

// Con la app abierta, el aviso se ve igualmente arriba.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

async function register(): Promise<void> {
  const id = projectId();
  if (!id) return;
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id });
  await api.registerPushToken(token);
  await prefs.set(TOKEN_KEY, token);
}

/** Al cerrar sesión: este móvil deja de recibir los avisos de esa persona. */
export async function forgetPushToken(): Promise<void> {
  const token = await prefs.get(TOKEN_KEY).catch(() => null);
  if (token) await api.unregisterPushToken(token).catch(() => undefined);
}

type Data = { groupId?: string; link?: string; day?: string | null };

function open(data: Data) {
  if (!data.groupId || !data.link) return;
  const pathname = `/group/[groupId]/${data.link}` as const;
  router.push({ pathname: pathname as '/group/[groupId]/cuadrante', params: data.day ? { groupId: data.groupId, day: data.day } : { groupId: data.groupId } });
}

/** Con sesión: registra el móvil y abre la pantalla del aviso que se toque. */
export function usePush(userId: string | undefined) {
  useEffect(() => {
    if (!userId) return;
    void register().catch(() => undefined);
  }, [userId]);

  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!userId || !last) return;
    open(last.notification.request.content.data as Data);
    void Notifications.clearLastNotificationResponseAsync?.();
  }, [userId, last]);
}
