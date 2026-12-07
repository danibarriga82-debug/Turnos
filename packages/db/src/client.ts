import pg from 'pg';

/**
 * Conexión a PostgreSQL con el driver `pg`.
 *
 * Los valores se devuelven como texto, tal cual los envía el servidor
 * (por ejemplo `t`/`f` para booleanos), sin convertirlos a tipos de
 * JavaScript. Así las herramientas de migración y las pruebas comparan
 * exactamente lo que guarda la base de datos.
 */
const RAW_TEXT = { getTypeParser: () => (value: string) => value } as unknown as pg.CustomTypesConfig;

/** Una fila: valores en el orden de las columnas; `null` si es NULL. */
export type Row = (string | null)[];

/** Abre una conexión, ejecuta `fn` y la cierra siempre. */
export async function withClient<T>(url: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url, types: RAW_TEXT });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/**
 * Ejecuta un guion SQL (una o varias sentencias separadas por `;`) y
 * devuelve las filas de todas las sentencias que devuelven filas, en orden.
 * Si una sentencia falla, se detiene y lanza el error de PostgreSQL;
 * al cerrarse la conexión se deshace cualquier transacción abierta.
 */
export async function runScript(client: pg.Client, sql: string): Promise<Row[]> {
  // Sin parámetros, `pg` usa el protocolo simple, que admite varias sentencias.
  const result = (await client.query({ text: sql, rowMode: 'array' })) as unknown as
    pg.QueryArrayResult<Row> | pg.QueryArrayResult<Row>[];
  const results = Array.isArray(result) ? result : [result];
  return results.flatMap((r) => r.rows ?? []);
}

/** Atajo: abre una conexión, ejecuta el guion y la cierra. */
export function sql(url: string, script: string): Promise<Row[]> {
  return withClient(url, (client) => runScript(client, script));
}

/** Escapa un literal de texto para SQL (para sentencias que no admiten parámetros). */
export function literal(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/** Escapa un identificador (nombre de rol, base de datos...). */
export function ident(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

/** Devuelve la misma URL con otro usuario, contraseña y base de datos. */
export function withCredentials(url: string, user: string, password: string | undefined, database: string): string {
  const u = new URL(url);
  u.username = encodeURIComponent(user);
  u.password = password === undefined ? '' : encodeURIComponent(password);
  u.pathname = `/${encodeURIComponent(database)}`;
  return u.toString();
}
