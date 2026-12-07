-- 0004: Autenticación con Better Auth (ver docs/adr/0004-autenticacion.md).
--
-- Better Auth usa la tabla users existente como su tabla de usuarios y
-- guarda sesiones, credenciales (hash Argon2 de la contraseña, cuentas de
-- Apple y Google) y códigos de verificación en tablas auth_*.
--
-- Se conecta con el rol turnos_auth (lo crea db:bootstrap):
--   - lee y escribe users sin depender de app.user_id (para el alta y el
--     inicio de sesión, cuando aún no se sabe quién es el usuario);
--   - es el único rol con acceso a las tablas auth_*.
-- El rol de la API (turnos_app) no puede leer sesiones ni contraseñas.

ALTER TABLE users
  ADD COLUMN email_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN image          text,
  ADD COLUMN updated_at     timestamptz NOT NULL DEFAULT now();

CREATE TABLE auth_sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  ip_address  text,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions (user_id);

-- Una fila por forma de entrar: provider_id = 'credential' (correo y
-- contraseña, con el hash en password), 'apple' o 'google'.
CREATE TABLE auth_accounts (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  account_id                text NOT NULL,
  provider_id               text NOT NULL,
  access_token              text,
  refresh_token             text,
  id_token                  text,
  access_token_expires_at   timestamptz,
  refresh_token_expires_at  timestamptz,
  scope                     text,
  password                  text,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, account_id)
);
CREATE INDEX auth_accounts_user_idx ON auth_accounts (user_id);

CREATE TABLE auth_verifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier  text NOT NULL,
  value       text NOT NULL,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_verifications_identifier_idx ON auth_verifications (identifier);

-- users ya tiene RLS (0003). Esta política solo se aplica a turnos_auth.
CREATE POLICY users_auth_service ON users TO turnos_auth USING (true) WITH CHECK (true);

REVOKE ALL ON auth_sessions, auth_accounts, auth_verifications FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO turnos_auth;
GRANT SELECT, INSERT, UPDATE ON users TO turnos_auth;
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_sessions, auth_accounts, auth_verifications TO turnos_auth;
