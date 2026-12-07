import { AsyncLocalStorage } from 'node:async_hooks';
import { Inject, Injectable } from '@nestjs/common';
import pg from 'pg';

export const APP_POOL = Symbol('APP_POOL');

/**
 * Acceso a la base de datos con el rol turnos_app (ver docs/adr/0002-aislamiento-rls.md).
 *
 * Cada petición autenticada se ejecuta dentro de `asUser`: una transacción
 * con `SET LOCAL app.user_id` fijado al usuario de la sesión. Row-Level
 * Security filtra entonces todas las consultas por las organizaciones de
 * ese usuario.
 *
 * `query` solo funciona dentro de `asUser`. Fuera, falla: así ninguna
 * consulta de la aplicación puede ejecutarse sin usuario por descuido.
 */
@Injectable()
export class DbService {
  private readonly current = new AsyncLocalStorage<pg.PoolClient>();

  constructor(@Inject(APP_POOL) private readonly pool: pg.Pool) {}

  async asUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Equivale a SET LOCAL app.user_id = '<uuid>', pero con el valor como
      // parámetro (SET no admite parámetros). `true` = solo esta transacción.
      await client.query("SELECT set_config('app.user_id', $1, true)", [userId]);
      const result = await this.current.run(client, fn);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async query<R extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params: unknown[] = []): Promise<R[]> {
    const client = this.current.getStore();
    if (!client) {
      throw new Error('Consulta fuera del contexto de un usuario: usa DbService.asUser (o una ruta autenticada).');
    }
    const result = await client.query<R>(text, params);
    return result.rows;
  }
}
