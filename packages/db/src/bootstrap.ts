import { ident, literal, sql } from './client.ts';

export const OWNER_ROLE = 'turnos_owner';
export const APP_ROLE = 'turnos_app';
export const AUTH_ROLE = 'turnos_auth';

export interface BootstrapOptions {
  /** URL de un superusuario, conectada a la base de datos `postgres`. */
  adminUrl: string;
  database: string;
  ownerPassword: string;
  appPassword: string;
  authPassword: string;
}

/**
 * Prepara un servidor PostgreSQL: crea los tres roles y la base de datos.
 *  - turnos_owner: propietario del esquema; solo lo usan las migraciones.
 *  - turnos_app:   rol con el que se conecta la API. No es propietario y
 *                  no puede saltarse Row-Level Security.
 *  - turnos_auth:  rol de Better Auth (alta, inicio de sesión, sesiones).
 *                  Ver docs/adr/0004-autenticacion.md.
 * Se puede ejecutar varias veces sin efectos duplicados.
 */
export async function bootstrap(opts: BootstrapOptions): Promise<void> {
  // ALTER ROLE ... PASSWORD no admite parámetros: se escapa con literal().
  await sql(opts.adminUrl, `
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${literal(OWNER_ROLE)}) THEN
        CREATE ROLE ${ident(OWNER_ROLE)} LOGIN NOSUPERUSER NOBYPASSRLS;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${literal(APP_ROLE)}) THEN
        CREATE ROLE ${ident(APP_ROLE)} LOGIN NOSUPERUSER NOBYPASSRLS;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${literal(AUTH_ROLE)}) THEN
        CREATE ROLE ${ident(AUTH_ROLE)} LOGIN NOSUPERUSER NOBYPASSRLS;
      END IF;
    END
    $$;
    ALTER ROLE ${ident(OWNER_ROLE)} PASSWORD ${literal(opts.ownerPassword)};
    ALTER ROLE ${ident(APP_ROLE)} PASSWORD ${literal(opts.appPassword)};
    ALTER ROLE ${ident(AUTH_ROLE)} PASSWORD ${literal(opts.authPassword)};
  `);

  const exists = await sql(opts.adminUrl, `SELECT 1 FROM pg_database WHERE datname = ${literal(opts.database)}`);
  if (exists.length === 0) {
    // CREATE DATABASE no puede ir dentro de una transacción: va sola.
    await sql(opts.adminUrl, `CREATE DATABASE ${ident(opts.database)} OWNER ${ident(OWNER_ROLE)}`);
  }
  // citext es una extensión de confianza, pero se instala como superusuario
  // para no depender de la configuración del servidor.
  const dbAdminUrl = new URL(opts.adminUrl);
  dbAdminUrl.pathname = `/${encodeURIComponent(opts.database)}`;
  await sql(dbAdminUrl.toString(), `
    CREATE EXTENSION IF NOT EXISTS citext;
    REVOKE ALL ON DATABASE ${ident(opts.database)} FROM PUBLIC;
    GRANT CONNECT ON DATABASE ${ident(opts.database)} TO ${ident(APP_ROLE)}, ${ident(AUTH_ROLE)};
    REVOKE CREATE ON SCHEMA public FROM PUBLIC;
  `);
}

/** Borra la base de datos (solo para pruebas). */
export async function dropDatabase(adminUrl: string, database: string): Promise<void> {
  await sql(adminUrl, `DROP DATABASE IF EXISTS ${ident(database)} WITH (FORCE)`);
}
