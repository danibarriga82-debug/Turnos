# apps/api

Servidor NestJS. Pendiente: se crea en cuanto haya acceso al registro de npm.

Primeros módulos: identidad y acceso (autenticación, sesiones), organizaciones y grupos.
Cada petición abrirá una transacción con `SET LOCAL app.user_id` (ver docs/adr/0002-aislamiento-rls.md)
y comprobará permisos con `@turnos/domain`.
