# ADR 0004: Autenticación con Better Auth en nuestro servidor

Estado: aceptada (2026-12-07)

## Decisión

El documento de arquitectura dejaba abierto «librería probada o proveedor gestionado». El propietario del producto elige **librería en nuestro servidor**: Better Auth, dentro de la API NestJS.

- Correo y contraseña, con hash **Argon2id** (`@node-rs/argon2`).
- Inicio de sesión con Apple y Google: preparado; se activa al rellenar sus credenciales en `.env`.
- La app Expo usa el plugin de Expo de Better Auth y guarda la sesión cifrada en el llavero del teléfono (`expo-secure-store`).
- Better Auth usa nuestra tabla `users` (columnas `display_name`, `email_verified`...) y sus propias tablas `auth_sessions`, `auth_accounts` y `auth_verifications` (migración `0004_auth.sql`).
- Los ID son UUID generados por PostgreSQL, igual que el resto del esquema.

## Un tercer rol de base de datos: `turnos_auth`

Better Auth tiene que crear usuarios y comprobar sesiones antes de saber quién es el usuario. El rol de la API, `turnos_app`, no ve nada sin `app.user_id` (ADR 0002), así que Better Auth no puede usarlo.

Better Auth se conecta con `turnos_auth`:

- puede leer y escribir `users` mediante una política RLS propia (`users_auth_service`);
- es el único rol con acceso a las tablas `auth_*`, que guardan los hashes de las contraseñas y los tokens de sesión;
- no tiene acceso a organizaciones, grupos, pertenencias ni auditoría.

`turnos_app` no puede leer las tablas `auth_*`. Hay pruebas que lo comprueban.

## Cómo se aplica en cada petición

1. `AuthGuard` pide la sesión a Better Auth. Sin sesión válida, responde 401. Las rutas públicas se marcan con `@Public()`.
2. `UserContextInterceptor` abre una transacción con `turnos_app` y ejecuta `SELECT set_config('app.user_id', <id>, true)`, que equivale a `SET LOCAL app.user_id`, pero admite el valor como parámetro.
3. El controlador consulta con `DbService.query`, que falla si se llama fuera de esa transacción.
4. Los permisos por rol se comprueban con `@turnos/domain` (por ejemplo, crear grupos).

## Recuperar la contraseña (decisión S4)

- Plugin `emailOTP` de Better Auth: la persona pide un código de 6 cifras, le llega por correo y lo escribe en la app junto con la nueva contraseña. Un código, y no un enlace, porque abrir la app desde un enlace del correo necesita un dominio propio (enlaces universales).
- El plugin trae también iniciar sesión y verificar el correo con código. No los usamos (S1): sus rutas están desactivadas con `disabledPaths`, y hay una prueba que lo comprueba.
- El código se guarda cifrado (hash) en `auth_verifications`, caduca a los 10 minutos y admite 3 intentos. Al cambiar la contraseña se cierran todas las sesiones.
- El correo se envía por SMTP con nodemailer, desde una cuenta de Gmail con contraseña de aplicación (`SMTP_*` en `.env`). Sin `SMTP_USER`, en desarrollo el correo se escribe en la consola de la API; en producción la API no arranca sin él. Cambiar Gmail por un servicio profesional solo cambia esas variables.

## Alternativas descartadas

- Proveedor gestionado (Clerk, Auth0, Supabase Auth): menos código, pero coste por usuario activo y datos personales en un tercero.
- Sistema de sesiones propio: el documento de arquitectura lo descarta (no se escribe criptografía propia).
