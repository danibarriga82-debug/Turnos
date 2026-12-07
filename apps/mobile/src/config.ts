import Constants from 'expo-constants';

/**
 * Dirección de la API.
 *
 * 1. Si existe EXPO_PUBLIC_API_URL (en apps/mobile/.env.local), se usa esa.
 * 2. Si no, en desarrollo se deduce de la dirección del ordenador que sirve
 *    la app a Expo Go (la misma IP, puerto 3000). Así el iPhone encuentra la
 *    API de tu PC en la red local sin configurar nada.
 */
function resolveApiUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');

  const hostUri = Constants.expoConfig?.hostUri; // p. ej. "192.168.1.20:8081"
  const host = hostUri?.split(':')[0];
  if (host) return `http://${host}:3000`;

  return 'http://localhost:3000';
}

export const API_URL = resolveApiUrl();
