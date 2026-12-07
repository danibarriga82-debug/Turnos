# Turnos (nombre provisional)

Aplicación de gestión de turnos, cuadrantes, solicitudes y reparto justo de días libres, para cualquier organización que trabaje con turnos. App para iOS y Android, con panel web para administradores.

Documento de análisis y arquitectura: https://claude.ai/artifact/78epxY8tLrpUCALqbd7URw

## Estado

Fase 0 (fundaciones): terminada en local; pendiente de la primera ejecución del CI en GitHub.

| Pieza | Estado |
| --- | --- |
| Monorepo, TypeScript estricto, CI | Hecho (CI pendiente de su primera ejecución en GitHub) |
| Base de datos multiorganización con Row-Level Security | Hecho y probado |
| Registro de auditoría inmutable | Hecho y probado |
| Roles y permisos (`@turnos/domain`) | Hecho y probado |
| Servidor NestJS (`apps/api`), con `app.user_id` fijado en cada petición | Hecho y probado |
| Autenticación con Better Auth: correo y contraseña (Argon2id) | Hecho y probado. Apple y Google: preparados, faltan sus credenciales |
| App Expo (`apps/mobile`), se abre en Expo Go | Hecho: alta, inicio de sesión, organizaciones |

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
docker compose up -d --wait   # PostgreSQL 16 en localhost:5432 (usuario y contraseña: postgres)
pnpm install
pnpm typecheck
pnpm test
```

Las pruebas usan por defecto el PostgreSQL de `docker-compose.yml`. Para usar otro, define `TEST_DATABASE_ADMIN_URL` con la URL de un superusuario conectada a la base `postgres`.

Las pruebas crean una base de datos temporal, aplican las migraciones, comprueban el aislamiento entre organizaciones, los roles y la auditoría, y la borran al terminar.

## Preparar el entorno de desarrollo

```bash
docker compose up -d --wait
cp .env.example .env   # cambia contraseñas, BETTER_AUTH_SECRET y BETTER_AUTH_URL (IP de tu PC)
pnpm db:bootstrap      # crea los roles turnos_owner, turnos_app y turnos_auth y la base de datos
pnpm db:migrate        # aplica las migraciones pendientes
```

Los dos comandos leen `.env` por sí mismos.

## Arrancar

```bash
pnpm dev:api           # API en el puerto 3000
pnpm dev:mobile        # app Expo: escanea el QR con el iPhone (Expo Go)
```

Detalles en `apps/api/README.md` y `apps/mobile/README.md`.

## Reglas de trabajo

- Las migraciones publicadas no se editan: se añade una nueva. La herramienta lo comprueba.
- Ninguna fase se cierra con pruebas en rojo ni errores conocidos.
- Cada decisión técnica se documenta en `docs/adr/`; cada decisión funcional, en `docs/decisiones-funcionales.md`.
