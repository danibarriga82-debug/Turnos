# Despliegue en Railway

La API se despliega en Railway con el `Dockerfile` de la raíz. Railway ya no lee
`railway.json` en los servicios nuevos: en *Settings* se pone *Builder*
«Dockerfile» y *Healthcheck Path* `/health`. Al arrancar, el contenedor:

1. prepara los roles y la base de datos (`pnpm db:bootstrap`, se puede repetir);
2. aplica las migraciones que falten (`pnpm db:migrate`);
3. arranca la API. Railway comprueba que responde en `/health`.

## Proyecto en Railway

En el mismo proyecto:

- **Postgres**: la plantilla de PostgreSQL de Railway. Da un superusuario
  (`postgres`) y una dirección interna (`postgres.railway.internal`).
- **API**: desde el repositorio de GitHub, rama `main`. Cada vez que se sube
  algo a `main`, se vuelve a desplegar.

- **Bucket** y **Copias**: las copias de seguridad de cada noche (más abajo).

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
| `WEB_ORIGINS` | la misma dirección pública |
| `MAIL_DISABLED` | `true` mientras no haya correo; quitarla al poner `SMTP_USER` y `SMTP_PASSWORD` |

`PORT` se fija en `8080`, el puerto de la dirección pública.

## Versión web

El mismo `Dockerfile` exporta la app para el navegador y la API la sirve desde su
propia dirección (`WEB_DIR`, `apps/api/src/web.ts`). Así la cookie de sesión
funciona también en Safari. Se puede añadir a la pantalla de inicio del móvil.
Los enlaces de invitación abren esta versión cuando la API está en internet.

`CLIENT_IP_HEADER=x-real-ip` (puesta en el `Dockerfile`) es la cabecera con la IP
de quien llama: sin ella, el límite de intentos se compartiría entre todos.

## Copias de seguridad

Las copias propias de Railway piden el plan Pro, así que las hace un servicio
aparte (`ops/backup`), del mismo repositorio:

- Almacén: un *Bucket* llamado `Bucket`, en Europa.
- Servicio `Copias`: `RAILWAY_DOCKERFILE_PATH=ops/backup/Dockerfile` y, en
  *Settings → Cron Schedule*, `0 3 * * *` (a las 3:00 UTC).
- Variables: `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE=turnos`, y
  `BUCKET`, `ENDPOINT`, `REGION`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY` como
  referencias al almacén (`${{Bucket.BUCKET}}`, etc.).

Se guardan 30 copias (`turnia-00.dump` a `turnia-29.dump`); cada noche se pisa la
de hace 30 días. Antes de guardarla comprueba que contiene las tablas, y después
la descarga y la compara. Si algo falla, la ejecución termina con error.

Son datos personales: el almacén es privado, y lo que alguien borre de la app
sigue en las copias hasta 30 días. Las copias están en la misma cuenta de Railway
que la base de datos: no protegen si se pierde la cuenta.

### Recuperar una copia

Siempre en una base de datos nueva, sin tocar la actual. En un contenedor de la
imagen de copias con las mismas variables:

```
sh /backup/restore.sh list
sh /backup/restore.sh turnia-07.dump turnos_recuperada
```

Después, en el servicio API, cambiar `turnos` por `turnos_recuperada` en
`DATABASE_NAME` y en las tres direcciones `DATABASE_*_URL`, y en el servicio
Copias en `PGDATABASE`. Al arrancar, la API pone los permisos que faltan. En un
servidor nuevo hay que arrancar antes la API una vez, para que cree los roles.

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
