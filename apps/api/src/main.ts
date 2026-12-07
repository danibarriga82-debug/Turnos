import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = await createApp(config);
// 0.0.0.0: accesible desde otros dispositivos de la red (el iPhone con Expo Go).
await app.listen(config.port, '0.0.0.0');
console.log(`API escuchando en el puerto ${config.port} (${config.authBaseUrl})`);
