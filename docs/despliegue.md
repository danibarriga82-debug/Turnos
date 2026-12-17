# Despliegue en Railway

La API se despliega en Railway con el `Dockerfile` de la raíz (configurado en
`railway.json`). Al arrancar, el contenedor:

1. prepara los roles y la base de datos (`pnpm db:bootstrap`, se puede repetir);
2. aplica las migraciones que falten (`pnpm db:migrate`);
3. arranca la API. Railway comprueba que responde en `/health`.

## Proyecto en Railway

Dos servicios en el mismo proyecto:

- **Postgres**: la plantilla de PostgreSQL de Railway. Da un superusuario
  (`postgres`) y una dirección interna (`postgres.railway.internal`).
- **API**: desde el repositorio de GitHub, rama `main`. Cada vez que se sube
  algo a `main`, se vuelve a desplegar.

Copias de seguridad: en el servicio Postgres, pestaña *Backups*, programar una
copia diaria.

## Variables del servicio API

`${{Postgres.PGPASSWORD}}` y similares son referencias de Railway a las
variables del servicio Postgres. Las contraseñas de los tres roles y el secreto
se generan una vez (32 caracteres o más, aleatorios) y no se cambian.

| Variable | Valor |
| --- | --- |
| `DATABASE_ADMIN_URL` | `postgresql://postgres:${{Postgres.PGPASSWORD}}@postgres.railway.internal:5432/postgres` |
| `DATABASE_NAME` | `turnos` |
| `OWNER_PASSWORD`, `APP_PASSWORD`, `AUTH_PASSWORD` | una contraseña aleatoria distinta para cada uno |
| `DATABASE_OWNER_URL` | `postgresql://turnos_owner:${{OWNER_PASSWORD}}@postgres.railway.internal:5432/turnos` |
| `DATABASE_APP_URL` | `postgresql://turnos_app:${{APP_PASSWORD}}@postgres.railway.internal:5432/turnos` |
| `DATABASE_AUTH_URL` | `postgresql://turnos_auth:${{AUTH_PASSWORD}}@postgres.railway.internal:5432/turnos` |
| `BETTER_AUTH_SECRET` | aleatorio, 32 caracteres o más |
| `BETTER_AUTH_URL` | la dirección pública de la API, p. ej. `https://turnia-api.up.railway.app` |
| `TRUSTED_ORIGINS` | `turnos://,exp://` (quitar `exp://` cuando ya no se use Expo Go) |
| `WEB_ORIGINS` | la dirección del panel web, cuando lo haya |
| `MAIL_DISABLED` | `true` mientras no haya correo; quitarla al poner `SMTP_USER` y `SMTP_PASSWORD` |

`PORT` lo pone Railway.

## La app apuntando al servidor

Para probar con Expo Go contra el servidor, en `apps/mobile/.env.local`:

```
EXPO_PUBLIC_API_URL=https://turnia-api.up.railway.app
```

y reiniciar Expo. Sin ese archivo, la app vuelve a usar la API de este ordenador.

## Probarlo en local

```
docker build -t turnia-api .
```

y arrancarlo con las mismas variables apuntando a un PostgreSQL vacío.
