/** Configuración de la API, leída de variables de entorno (ver .env.example). */
export interface ApiConfig {
  port: number;
  /** Rol turnos_app: consultas de la aplicación, siempre con app.user_id. */
  databaseAppUrl: string;
  /** Rol turnos_auth: solo Better Auth. */
  databaseAuthUrl: string;
  /** Secreto para firmar sesiones (32 caracteres o más). */
  authSecret: string;
  /** URL pública de la API, p. ej. http://192.168.1.20:3000 */
  authBaseUrl: string;
  /** Orígenes de confianza adicionales (esquema de la app, panel web). */
  trustedOrigins: string[];
  google?: { clientId: string; clientSecret: string };
  apple?: { clientId: string; clientSecret: string; appBundleIdentifier?: string };
}

export const API_CONFIG = Symbol('API_CONFIG');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const required = (name: string): string => {
    const value = env[name];
    if (!value) throw new Error(`Falta la variable de entorno ${name} (ver .env.example)`);
    return value;
  };

  const authSecret = required('BETTER_AUTH_SECRET');
  if (authSecret.length < 32) throw new Error('BETTER_AUTH_SECRET debe tener al menos 32 caracteres');

  const config: ApiConfig = {
    port: Number(env.PORT ?? 3000),
    databaseAppUrl: required('DATABASE_APP_URL'),
    databaseAuthUrl: required('DATABASE_AUTH_URL'),
    authSecret,
    authBaseUrl: required('BETTER_AUTH_URL'),
    trustedOrigins: (env.TRUSTED_ORIGINS ?? 'turnos://').split(',').map((o) => o.trim()).filter(Boolean),
  };

  // Apple y Google solo se activan si están configurados.
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    config.google = { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET };
  }
  if (env.APPLE_CLIENT_ID && env.APPLE_CLIENT_SECRET) {
    config.apple = { clientId: env.APPLE_CLIENT_ID, clientSecret: env.APPLE_CLIENT_SECRET };
    if (env.APPLE_APP_BUNDLE_IDENTIFIER) config.apple.appBundleIdentifier = env.APPLE_APP_BUNDLE_IDENTIFIER;
  }
  return config;
}
