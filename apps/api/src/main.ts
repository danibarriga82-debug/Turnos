import { networkInterfaces } from 'node:os';
import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = await createApp(config);
// 0.0.0.0: accesible desde otros dispositivos de la red (el iPhone con Expo Go).
await app.listen(config.port, '0.0.0.0');

// Direcciones por las que el iPhone puede llegar a la API (la IP la da el router y puede cambiar).
const lan = Object.values(networkInterfaces()).flat()
  .filter((a) => a && a.family === 'IPv4' && !a.internal)
  .map((a) => `http://${a!.address}:${config.port}`);
console.log(`API escuchando en el puerto ${config.port}: ${lan.join(', ') || `http://localhost:${config.port}`}`);
