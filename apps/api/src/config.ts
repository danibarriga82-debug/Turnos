import { networkInterfaces } from 'node:os';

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
  /**
   * Direcciones desde las que el panel web (la app en el navegador) puede
   * llamar a la API con la sesión (CORS). También son de confianza para Better Auth.
   */
  webOrigins: string[];
  google?: { clientId: string; clientSecret: string };
  apple?: { clientId: string; clientSecret: string; appBundleIdentifier?: string };
  /** Mandar los avisos al móvil (N2). Apagado en las pruebas; en la API, encendido salvo PUSH_ENABLED=false. */
  pushEnabled?: boolean;
  /** Envío de correo (códigos para recuperar la contraseña). Sin él, en desarrollo se escriben en la consola. */
  smtp?: SmtpConfig;
  /** En producción sin correo todavía (MAIL_DISABLED=true): no se envía nada y no se escriben los códigos. */
  mailDisabled?: boolean;
  /** Carpeta con la app exportada para el navegador; si está, la API la sirve (web.ts). */
  webDir?: string;
  /** Cabecera en la que el servidor de delante pone la IP de quien llama (límite de intentos). */
  clientIpHeader?: string;
}

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  /** Remitente, p. ej. "Turnos <turnos.app@gmail.com>". */
  from: string;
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
    trustedOrigins: [],
    webOrigins: env.WEB_ORIGINS ? list(env.WEB_ORIGINS) : devWebOrigins(),
    pushEnabled: env.PUSH_ENABLED !== 'false',
  };
  config.trustedOrigins = [...list(env.TRUSTED_ORIGINS ?? 'turnos://'), ...config.webOrigins];

  if (env.WEB_DIR) config.webDir = env.WEB_DIR;
  if (env.CLIENT_IP_HEADER) config.clientIpHeader = env.CLIENT_IP_HEADER;

  if (env.SMTP_USER) {
    config.smtp = {
      host: env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(env.SMTP_PORT || 465),
      user: env.SMTP_USER,
      password: required('SMTP_PASSWORD'),
      from: env.MAIL_FROM || `Turnia <${env.SMTP_USER}>`,
    };
  } else if (env.NODE_ENV === 'production') {
    // Mientras no haya correo, hay que decirlo a propósito: sin él no se puede recuperar la contraseña.
    if (env.MAIL_DISABLED !== 'true') {
      throw new Error('En producción hace falta configurar el correo (SMTP_USER y SMTP_PASSWORD), o MAIL_DISABLED=true mientras no lo haya');
    }
    config.mailDisabled = true;
  }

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

const list = (text: string) => text.split(',').map((o) => o.trim()).filter(Boolean);

/**
 * En desarrollo, sin WEB_ORIGINS: el panel web que sirve Expo (puerto 8081)
 * en este ordenador, por localhost o por su IP de la red local.
 */
function devWebOrigins(): string[] {
  const lan = Object.values(networkInterfaces()).flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a!.address);
  return ['localhost', '127.0.0.1', ...lan].map((host) => `http://${host}:8081`);
}
