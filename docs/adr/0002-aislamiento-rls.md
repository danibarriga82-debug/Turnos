# ADR 0002: Aislamiento entre organizaciones con Row-Level Security

Estado: aceptada (2026-12-07)

## Decisión

Una sola base de datos compartida. Cada tabla de datos de cliente lleva `organization_id` y tiene Row-Level Security activado.

- La API se conecta con `turnos_app`, que no es propietario de las tablas ni puede saltarse RLS.
- En cada transacción la API fija el usuario autenticado: `SET LOCAL app.user_id = '<uuid>'`.
- Sin ese valor, ninguna consulta devuelve filas.
- Las migraciones se ejecutan con `turnos_owner`.
- Las operaciones que las políticas no pueden expresar (crear una organización antes de que exista la pertenencia) son funciones `SECURITY DEFINER` en el esquema `app`, con comprobaciones explícitas.
- Un grupo o una pertenencia nunca cambian de organización (disparador).

## Qué protege y qué no

Protege de errores de la API: una consulta sin filtro por organización no devuelve datos ajenos (hay una prueba que lo simula). No protege de una API comprometida, que podría fijar cualquier `app.user_id`. Los permisos finos por rol se comprueban también en la API con `@turnos/domain`.

## Alternativas descartadas

- Una base de datos por organización: aislamiento máximo, pero migraciones y copias multiplicadas por cada cliente; inviable con autoservicio y miles de grupos pequeños.
- Filtrar solo en el código: un único `WHERE` olvidado expone datos de otra organización.
