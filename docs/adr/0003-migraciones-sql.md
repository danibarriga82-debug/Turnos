# ADR 0003: Migraciones en SQL plano

Estado: aceptada (2026-12-07). Revisada el 2026-12-07: `psql` sustituido por el driver `pg`.

## Decisión

Las migraciones son ficheros SQL numerados en `packages/db/migrations`, aplicados por una herramienta propia mínima (`packages/db/src/migrate.ts`):

- cada migración va en su propia transacción;
- se registran con su suma de comprobación en `schema_migrations`;
- si una migración ya aplicada cambia, la herramienta se detiene.

La herramienta, la preparación de la base de datos (`bootstrap.ts`) y las pruebas se conectan a PostgreSQL con el driver de Node `pg` (`packages/db/src/client.ts`). Los valores se leen como texto, sin conversión, para comparar exactamente lo que guarda la base de datos.

El ORM de la API (Drizzle, que trabaja bien con SQL existente) se usará para consultas tipadas, no para generar el esquema.

## Motivo

Las políticas de Row-Level Security, los disparadores de auditoría y las funciones `SECURITY DEFINER` se escriben en SQL de todas formas. Tener todo el esquema en SQL evita dos fuentes de verdad.

## Revisión: de `psql` a `pg`

La primera versión ejecutaba el cliente de línea de órdenes `psql`, porque la fase 0 se construyó sin acceso a npm. Eso obligaba a instalar `psql` en cada equipo y en el CI. Con acceso a npm, se usa `pg`, que es además el driver que usará la API:

- no hace falta instalar nada aparte de Node y un PostgreSQL (por ejemplo, el de `docker-compose.yml`);
- los errores llegan como objetos de PostgreSQL, no como texto de la consola;
- las funciones de `packages/db` pasan a ser asíncronas.

## Consecuencia

Esta decisión sustituye a la opción «Prisma o Drizzle» del documento de arquitectura: Drizzle para consultas, SQL para el esquema.
