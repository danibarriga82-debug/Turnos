# Turnos (nombre provisional)

Aplicación de gestión de turnos, cuadrantes, solicitudes y reparto justo de días libres, para cualquier organización que trabaje con turnos. App para iOS y Android, con panel web para administradores.

Documento de análisis y arquitectura: https://claude.ai/artifact/78epxY8tLrpUCALqbd7URw

## Estado

Fase 0 (fundaciones): terminada. Fase 1 (organizaciones y acceso): terminada (invitaciones a grupos, lista de miembros y recuperar la contraseña por correo). Fase 2 (cuadrantes y turnos): terminada: tipos de turno y ausencia de cada grupo y cuadrante individual y del grupo por semana, mes y año; organizarlo sin empleados (turno del grupo y empleados ficticios) ciclos que se repiten en bucle (adelantado de la fase 3) y festivos de España (F3, H1: nacionales y autonómicos del BOE de 2026 y 2027, y locales a mano) avisos de descansos y horas (B2) y panel web (H2: la misma app en el navegador). Fase 3 (ciclos): hecha dentro de la fase 2. Fase 4 (solicitudes y saldos): terminada: pedir días libres, aprobar o rechazar, delegar la aprobación y que el cuadrante cambie solo (R1, R2), saldos de días por año (R3, R4), solo días libres, límite de personas libres al día con aviso y ver quién ha pedido (R5, R6, R7), normas de reparto (R8, R9), intercambio de turnos (R10) e histórico (R11). Avisos dentro de la app (N1): hechos; los del móvil con la app cerrada, pendientes de instalar Turnos como app propia. Perfil de cada persona con foto, y foto de la organización (U1, U2). Borrar la cuenta desde «Mi perfil» y nombrar administradores de la organización (A7, A8). Quitar a personas de un grupo (A9). Organizador y trabajador, o solo organizador (A10).

| Pieza | Estado |
| --- | --- |
| Monorepo, TypeScript estricto, CI | Hecho; el CI de GitHub pasa |
| Base de datos multiorganización con Row-Level Security | Hecho y probado |
| Registro de auditoría inmutable | Hecho y probado |
| Roles y permisos (`@turnos/domain`) | Hecho y probado |
| Servidor NestJS (`apps/api`), con `app.user_id` fijado en cada petición | Hecho y probado |
| Autenticación con Better Auth: correo y contraseña (Argon2id) | Hecho y probado. Apple y Google: preparados, faltan sus credenciales |
| App Expo (`apps/mobile`), se abre en Expo Go | Hecho: alta, inicio de sesión, organizaciones, grupos |
| Invitaciones a grupos por enlace y QR, con aprobación (decisiones I1 a I12) | Hecho y probado |
| Recuperar la contraseña con un código por correo (S4) | Hecho y probado, también desde el iPhone. Se envía desde la cuenta de Gmail de la app (ver `.env.example`); `pnpm --filter @turnos/api check:smtp` comprueba la conexión sin enviar nada |

## Estructura

```
apps/
  api/          servidor NestJS (Better Auth, aislamiento por petición)
  mobile/       app Expo para iOS, Android y web
packages/
  db/           migraciones SQL, herramienta de migración y pruebas de aislamiento
  domain/       reglas de negocio puras, sin dependencias (roles y permisos)
docs/
  adr/          decisiones técnicas
  decisiones-funcionales.md
```

## Requisitos

- Node.js 22.18 o superior (ejecuta TypeScript directamente).
- pnpm 10.
- PostgreSQL 16. Lo más sencillo: Docker, con el `docker-compose.yml` del proyecto.

## Pruebas

```bash
docker compose up -d --wait   # PostgreSQL 16: desarrollo en el puerto 5432, pruebas en el 5433
pnpm install
pnpm typecheck
pnpm test
```

Las pruebas usan por defecto el PostgreSQL de pruebas (puerto 5433), separado del de desarrollo: los roles de PostgreSQL son de todo el servidor y las pruebas les cambian la contraseña. Para usar otro servidor, define `TEST_DATABASE_ADMIN_URL` con la URL de un superusuario conectada a la base `postgres`. Nunca uses el de desarrollo o producción.

Las pruebas crean una base de datos temporal, aplican las migraciones, comprueban el aislamiento entre organizaciones, los roles y la auditoría, y la borran al terminar.

## Preparar el entorno de desarrollo

```bash
docker compose up -d --wait
cp .env.example .env   # cambia las contraseñas y BETTER_AUTH_SECRET
pnpm db:bootstrap      # crea los roles turnos_owner, turnos_app y turnos_auth y la base de datos
pnpm db:migrate        # aplica las migraciones pendientes
```

Los dos comandos leen `.env` por sí mismos.

## Arrancar

```bash
pnpm dev:api           # API en el puerto 3000
pnpm dev:mobile        # app Expo: escanea el QR con el iPhone (Expo Go)
```

El panel web es la misma app en el navegador: con `pnpm dev:mobile` en marcha, abre http://localhost:8081 en el ordenador.

Detalles en `apps/api/README.md` y `apps/mobile/README.md`.

## Reglas de trabajo

- Las migraciones publicadas no se editan: se añade una nueva. La herramienta lo comprueba.
- Ninguna fase se cierra con pruebas en rojo ni errores conocidos.
- Cada decisión técnica se documenta en `docs/adr/`; cada decisión funcional, en `docs/decisiones-funcionales.md`.
