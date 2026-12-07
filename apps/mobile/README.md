# apps/mobile

App Expo (SDK 58, React Native) para iOS, Android y, más adelante, el panel web.

Fase 0: inicio de sesión y alta con correo y contraseña, lista de organizaciones propias y alta de una organización.

## Abrirla en el iPhone con Expo Go

1. Instala **Expo Go** desde la App Store.
2. El iPhone y el PC tienen que estar en la misma Wi-Fi.
3. En el PC, arranca la API (`pnpm dev:api`) y, en otra terminal, la app (`pnpm dev:mobile`).
4. Escanea el código QR que aparece con la cámara del iPhone.

La app busca la API en `EXPO_PUBLIC_API_URL` (archivo `apps/mobile/.env.local`, no se sube a git). Si no existe, usa la IP del PC que sirve la app, con el puerto 3000.

Si el iPhone no conecta, revisa que el cortafuegos de Windows permite a Node.js recibir conexiones en la red Wi-Fi.

## Dependencias

Instala paquetes con `pnpm exec expo install <paquete>`, que elige versiones compatibles con el SDK.
