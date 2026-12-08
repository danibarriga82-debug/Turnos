// Arranca Expo diciéndole la IP del ordenador en la red local (Wi-Fi o cable).
// Sin esto, Expo puede anunciar la IP de un adaptador virtual (WSL, Hyper-V)
// y el iPhone no lo encuentra. La IP la asigna el router y puede cambiar:
// por eso se detecta cada vez en lugar de escribirla en un archivo.
import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';

const VIRTUAL = /vethernet|wsl|hyper-v|virtual|vmware|vbox|loopback|docker|bluetooth/i;
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

function lanAddress() {
  const candidates = Object.entries(networkInterfaces())
    .filter(([name]) => !VIRTUAL.test(name))
    .flatMap(([name, addrs]) => (addrs ?? [])
      .filter((a) => a.family === 'IPv4' && !a.internal && PRIVATE.test(a.address))
      .map((a) => ({ name, address: a.address })));
  // Primero la Wi-Fi, luego el cable.
  candidates.sort((a, b) => Number(/wi-?fi|wlan/i.test(b.name)) - Number(/wi-?fi|wlan/i.test(a.name)));
  return candidates[0]?.address;
}

const host = process.env.REACT_NATIVE_PACKAGER_HOSTNAME || lanAddress();
if (host) console.log(`IP del ordenador en la red local: ${host} (API en http://${host}:3000)`);
else console.warn('No he encontrado la IP de la red local; Expo elegirá una por su cuenta.');

// Una sola línea de comando (con shell: true, para encontrar pnpm en Windows).
// Los argumentos extra solo pueden ser opciones sencillas de Expo, como --clear.
const extra = process.argv.slice(2).filter((arg) => /^--?[a-z][a-z-]*$/i.test(arg));
const child = spawn(['pnpm --filter @turnos/mobile start', ...extra].join(' '), {
  stdio: 'inherit',
  shell: true,
  env: host ? { ...process.env, REACT_NATIVE_PACKAGER_HOSTNAME: host } : process.env,
});
child.on('exit', (code) => process.exit(code ?? 0));
