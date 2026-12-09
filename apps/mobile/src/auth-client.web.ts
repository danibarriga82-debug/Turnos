import { emailOTPClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import { API_URL } from './config';

/**
 * Cliente de Better Auth para el panel web (la app en el navegador, H2).
 * Metro usa este archivo en web en lugar de auth-client.ts: el llavero del
 * teléfono (expo-secure-store) no existe en el navegador. Aquí la sesión es
 * una cookie que guarda el propio navegador y que JavaScript no puede leer.
 */
export const authClient = createAuthClient({
  baseURL: API_URL,
  fetchOptions: { credentials: 'include' },
  plugins: [emailOTPClient()],
});

/** En el navegador, la cookie de sesión la manda él solo. */
export async function sessionRequest(): Promise<{ headers: Record<string, string>; credentials: RequestCredentials }> {
  return { headers: {}, credentials: 'include' };
}
