# apps/mobile

App Expo (SDK 58, React Native) para iOS, Android y, más adelante, el panel web. Navegación con Expo Router: cada archivo de `src/app/` es una pantalla.

| Pantalla | Archivo |
| --- | --- |
| Inicio de sesión y alta | `src/app/sign-in.tsx` |
| Inicio: tus organizaciones, crear una, unirte con un código | `src/app/index.tsx` |
| Grupos de una organización | `src/app/org/[orgId].tsx` |
| Un grupo y las acciones que te permite | `src/app/group/[groupId]/index.tsx` |
| Invitar: QR, enlace para compartir, desactivar | `src/app/group/[groupId]/invite.tsx` |
| Solicitudes para entrar (aprobar o rechazar) | `src/app/group/[groupId]/requests.tsx` |
| Miembros (visible para todos salvo que el administrador la oculte) y permiso de invitar | `src/app/group/[groupId]/members.tsx` |
| Unirse con un enlace o un código | `src/app/unirse.tsx` |
| ¿Has olvidado la contraseña? (código por correo) | `src/app/recuperar.tsx` |

## Abrirla en el iPhone con Expo Go

1. Instala **Expo Go** desde la App Store e inicia sesión en ella con tu cuenta de Expo. En el PC, inicia sesión una vez con `pnpm exec expo login` (desde `apps/mobile`).
2. El iPhone y el PC tienen que estar en la misma Wi-Fi.
3. En el PC, arranca la API (`pnpm dev:api`) y, en otra terminal, la app (`pnpm dev:mobile`).
4. Escanea el código QR que aparece con la cámara del iPhone.

`pnpm dev:mobile` detecta la IP del PC en la Wi-Fi (`scripts/dev-mobile.mjs`) y la app busca la API en esa misma IP, puerto 3000. No hay que escribir la IP en ningún sitio: el router puede cambiarla. Solo si la API está en otro ordenador, pon `EXPO_PUBLIC_API_URL` en `apps/mobile/.env.local` (no se sube a git).

Si el iPhone no conecta, revisa que el cortafuegos de Windows permite a Node.js recibir conexiones en la red Wi-Fi.

## Enlaces de invitación

El QR y el enlace abren la pantalla `unirse` con el código. En Expo Go el enlace empieza por `exp://` y solo funciona mientras tu PC sirve la app; en la app publicada empezará por `turnos://`. Para que un enlace `https://` abra la app (o la tienda si no está instalada) hará falta un dominio propio.

## Dependencias

Instala paquetes con `pnpm exec expo install <paquete>`, que elige versiones compatibles con el SDK.
