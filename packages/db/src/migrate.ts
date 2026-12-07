import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runScript, withClient } from './client.ts';

const FILE_PATTERN = /^\d{4}_[a-z0-9_]+\.sql$/;

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

/**
 * Aplica, en orden, las migraciones de `dir` que aún no se han aplicado.
 * Cada migración va en su propia transacción: o entra entera o no entra.
 * Si una migración ya aplicada ha cambiado, se detiene: las migraciones
 * publicadas no se editan, se añade una nueva.
 */
export function migrate(ownerUrl: string, dir: string): Promise<MigrationResult> {
  return withClient(ownerUrl, async (client) => {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name        text PRIMARY KEY,
        checksum    text NOT NULL,
        applied_at  timestamptz NOT NULL DEFAULT now()
      )`);

    const done = new Map<string, string>();
    for (const [name, checksum] of await runScript(client, 'SELECT name, checksum FROM schema_migrations')) {
      if (name && checksum) done.set(name, checksum);
    }

    const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    const result: MigrationResult = { applied: [], skipped: [] };

    for (const file of files) {
      if (!FILE_PATTERN.test(file)) {
        throw new Error(`Nombre de migración no válido: ${file} (formato 0001_descripcion.sql)`);
      }
      const script = readFileSync(join(dir, file), 'utf8');
      const checksum = createHash('sha256').update(script).digest('hex');
      const previous = done.get(file);

      if (previous !== undefined) {
        if (previous !== checksum) {
          throw new Error(`La migración ${file} ha cambiado después de aplicarse. Crea una migración nueva.`);
        }
        result.skipped.push(file);
        continue;
      }

      await client.query('BEGIN');
      try {
        await runScript(client, script);
        await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [file, checksum]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
      result.applied.push(file);
    }
    return result;
  });
}
