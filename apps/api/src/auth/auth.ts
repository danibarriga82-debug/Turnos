import { expo } from '@better-auth/expo';
import { hash, verify } from '@node-rs/argon2';
import { betterAuth } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';
import { emailOTP } from 'better-auth/plugins';
import type pg from 'pg';
import type { ApiConfig } from '../config.js';
import { maskEmail, type Mailer } from '../mail.js';

export const AUTH = Symbol('AUTH');

/**
 * Better Auth sobre nuestra base de datos (ver docs/adr/0004-autenticacion.md).
 *  - Usa la tabla `users` como tabla de usuarios y las tablas `auth_*`.
 *  - Se conecta con el rol turnos_auth (`pool`).
 *  - Contraseñas con Argon2id, como pide el documento de arquitectura.
 *  - Recuperar la contraseña: código de 6 cifras por correo (decisión S4).
 */
export function createAuth(config: ApiConfig, pool: pg.Pool, mailer: Mailer) {
  return betterAuth({
    database: pool,
    secret: config.authSecret,
    baseURL: config.authBaseUrl,
    basePath: '/api/auth',
    trustedOrigins: config.trustedOrigins,
    advanced: {
      database: { generateId: 'uuid' },
      // El límite de intentos va por IP; detrás de Railway, la dice esta cabecera.
      ...(config.clientIpHeader ? { ipAddress: { ipAddressHeaders: [config.clientIpHeader] } } : {}),
    },
    // El plugin de códigos por correo trae también iniciar sesión y verificar
    // el correo con código. Solo usamos recuperar la contraseña (S1, S4).
    disabledPaths: [
      '/sign-in/email-otp',
      '/email-otp/send-verification-otp',
      '/email-otp/check-verification-otp',
      '/email-otp/verify-email',
      '/email-otp/request-email-change',
      '/email-otp/change-email',
      '/forget-password/email-otp',
    ],

    user: {
      modelName: 'users',
      fields: {
        name: 'display_name',
        emailVerified: 'email_verified',
        createdAt: 'created_at',
        updatedAt: 'updated_at',
      },
    },
    session: {
      modelName: 'auth_sessions',
      fields: {
        userId: 'user_id',
        expiresAt: 'expires_at',
        ipAddress: 'ip_address',
        userAgent: 'user_agent',
        createdAt: 'created_at',
        updatedAt: 'updated_at',
      },
    },
    account: {
      modelName: 'auth_accounts',
      fields: {
        userId: 'user_id',
        accountId: 'account_id',
        providerId: 'provider_id',
        accessToken: 'access_token',
        refreshToken: 'refresh_token',
        idToken: 'id_token',
        accessTokenExpiresAt: 'access_token_expires_at',
        refreshTokenExpiresAt: 'refresh_token_expires_at',
        createdAt: 'created_at',
        updatedAt: 'updated_at',
      },
    },
    verification: {
      modelName: 'auth_verifications',
      fields: { expiresAt: 'expires_at', createdAt: 'created_at', updatedAt: 'updated_at' },
    },

    emailAndPassword: {
      enabled: true,
      password: {
        hash: (password) => hash(password),
        verify: ({ hash: stored, password }) => verify(stored, password),
      },
      // Al cambiar la contraseña se cierran las sesiones abiertas en otros teléfonos.
      revokeSessionsOnPasswordReset: true,
    },
    socialProviders: {
      ...(config.google ? { google: config.google } : {}),
      ...(config.apple ? { apple: config.apple } : {}),
    },
    hooks: {
      // Deja constancia en la consola de cada petición de código, también si el
      // correo no tiene cuenta (a la persona se le responde igual en ambos casos).
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/email-otp/request-password-reset') return;
        const email = String((ctx.body as { email?: unknown } | undefined)?.email ?? '').trim().toLowerCase();
        const exists = email ? await ctx.context.internalAdapter.findUserByEmail(email) : null;
        console.log(`[correo] Piden un código para ${maskEmail(email)}${exists ? '' : ' (no tiene cuenta: no se envía nada)'}`);
      }),
    },
    plugins: [
      expo(),
      emailOTP({
        otpLength: 6,
        expiresIn: 10 * 60, // 10 minutos
        allowedAttempts: 3,
        storeOTP: 'hashed',
        disableSignUp: true,
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== 'forget-password') return;
          await mailer.send({
            to: email,
            subject: `${otp} es tu código para cambiar la contraseña`,
            text: `Tu código para cambiar la contraseña de Turnia es: ${otp}\n\n`
              + 'Caduca en 10 minutos. Si no lo has pedido tú, ignora este correo: tu contraseña no cambia.',
          });
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

/** Usuario autenticado de la petición. */
export interface SessionUser {
  id: string;
  email: string;
  name: string;
}
