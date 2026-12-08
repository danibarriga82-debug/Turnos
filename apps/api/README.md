# apps/api

Servidor NestJS. Autenticación con Better Auth y aislamiento por organización con Row-Level Security (ver `docs/adr/0002` y `0004`).

## Arrancar

Desde la raíz del proyecto, con PostgreSQL en marcha y `.env` preparado (ver README principal):

```bash
pnpm dev:api
```

La API escucha en el puerto 3000 de todas las interfaces de red, para que el móvil la alcance.

## Rutas

| Ruta | Sesión | Qué hace |
| --- | --- | --- |
| `GET /health` | No | Comprueba que la API responde |
| `/api/auth/*` | — | Better Auth: alta (`sign-up/email`), inicio (`sign-in/email`) y cierre de sesión (`sign-out`), sesión actual (`get-session`). Recuperar la contraseña (S4): `email-otp/request-password-reset` `{ email }` envía el código y `email-otp/reset-password` `{ email, otp, password }` la cambia |
| `GET /me` | Sí | Persona y organizaciones a las que pertenece |
| `GET /organizations` | Sí | Organizaciones propias y el papel en cada una |
| `POST /organizations` | Sí | Crea una organización; quien la crea queda como administrador (A3) |
| `GET /organizations/:id/groups` | Sí | Grupos de la organización (404 si no perteneces) |
| `POST /organizations/:id/groups` | Sí | Crea un grupo; solo el administrador de organización |
| `GET /groups/:id` | Sí | El grupo, tu papel y lo que puedes hacer en él |
| `GET /groups/:id/invitation` | Sí | Enlace activo del grupo (lo crea si no hay); administradores o quien tenga permiso de invitar |
| `POST /groups/:id/invitation/revoke` | Sí | Desactiva el enlace; solo administradores |
| `GET /groups/:id/join-requests` | Sí | Solicitudes pendientes para entrar; solo administradores |
| `POST /groups/:id/join-requests/:requestId/approve` · `/reject` | Sí | Aprueba o rechaza; solo administradores |
| `GET /groups/:id/members` | Sí | Miembros activos (I9): nombre y papel para todos; correo y permiso de invitar solo para administradores. Si el administrador la oculta, solo la ven ellos |
| `PATCH /groups/:id/settings` | Sí | `{ "membersVisibleToWorkers": false }` oculta la lista de miembros a los trabajadores; solo administradores |
| `PATCH /groups/:id/members/:userId` | Sí | `{ "canInvite": true }` da o quita el permiso de invitar; solo administradores |
| `GET /invitations/:codigo` | Sí | A qué grupo lleva un enlace |
| `POST /invitations/:codigo/join` | Sí | Pide entrar; queda pendiente de aprobación |

Las reglas de las invitaciones son las decisiones I1 a I8 de `docs/decisiones-funcionales.md`.

## Compilación

NestJS necesita decoradores con metadatos de tipos, que Node no ejecuta por sí mismo. SWC compila `src` y `test` a `dist`; `tsc` solo comprueba tipos.

## Pruebas

`pnpm test` compila y ejecuta `test/api.test.ts` contra una base de datos temporal en el PostgreSQL de `docker-compose.yml`.
