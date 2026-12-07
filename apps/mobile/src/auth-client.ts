import { expoClient } from '@better-auth/expo/client';
import { createAuthClient } from 'better-auth/react';
import * as SecureStore from 'expo-secure-store';
import { API_URL } from './config';

/**
 * Cliente de Better Auth. La sesión se guarda cifrada en el llavero del
 * teléfono (expo-secure-store), no en texto plano.
 */
export const authClient = createAuthClient({
  baseURL: API_URL,
  plugins: [
    expoClient({
      scheme: 'turnos',
      storagePrefix: 'turnos',
      storage: SecureStore,
    }),
  ],
});
