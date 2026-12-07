import { expo } from '@better-auth/expo';
import { hash, verify } from '@node-rs/argon2';
import { betterAuth } from 'better-auth';
import type pg from 'pg';
import type { ApiConfig } from '../config.js';

export const AUTH = Symbol('AUTH');

/**
 * Better Auth sobre nuestra base de datos (ver docs/adr/0004-autenticacion.md).
 *  - Usa la tabla `users` como tabla de usuarios y las tablas `auth_*`.
 *  - Se conecta con el rol turnos_auth (`pool`).
 *  - Contraseñas con Argon2id, como pide el documento de arquitectura.
 */
export function createAuth(config: ApiConfig, pool: pg.Pool) {
  return betterAuth({
    database: pool,
    secret: config.authSecret,
    baseURL: config.authBaseUrl,
    basePath: '/api/auth',
    trustedOrigins: config.trustedOrigins,
    advanced: { database: { generateId: 'uuid' } },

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
    },
    socialProviders: {
      ...(config.google ? { google: config.google } : {}),
      ...(config.apple ? { apple: config.apple } : {}),
    },
    plugins: [expo()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

/** Usuario autenticado de la petición. */
export interface SessionUser {
  id: string;
  email: string;
  name: string;
}
