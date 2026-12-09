import { expoClient } from '@better-auth/expo/client';
import { emailOTPClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import * as SecureStore from 'expo-secure-store';
import { API_URL } from './config';

/**
 * Cliente de Better Auth. La sesión se guarda cifrada en el llavero del
 * teléfono (expo-secure-store), no en texto plano.
 * emailOTPClient: recuperar la contraseña con un código por correo (S4).
 */
export const authClient = createAuthClient({
  baseURL: API_URL,
  plugins: [
    expoClient({
      scheme: 'turnos',
      storagePrefix: 'turnos',
      storage: SecureStore,
    }),
    emailOTPClient(),
  ],
});

/**
 * Cómo lleva la sesión cada llamada a la API. En el teléfono, la cookie se
 * pone a mano en la cabecera (el llavero no es del navegador). En el panel
 * web (auth-client.web.ts) la lleva el propio navegador.
 */
export async function sessionRequest(): Promise<{ headers: Record<string, string>; credentials: RequestCredentials }> {
  const cookie = await authClient.getCookie();
  return { headers: cookie ? { Cookie: cookie } : {}, credentials: 'omit' };
}
