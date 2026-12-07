// Uso:
//   node packages/db/src/cli.ts bootstrap   (necesita DATABASE_ADMIN_URL, DATABASE_NAME, OWNER_PASSWORD, APP_PASSWORD, AUTH_PASSWORD)
//   node packages/db/src/cli.ts migrate     (necesita DATABASE_OWNER_URL)
import { fileURLToPath } from 'node:url';
import { bootstrap } from './bootstrap.ts';
import { migrate } from './migrate.ts';

const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations', import.meta.url));

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Falta la variable de entorno ${name}`);
    process.exit(1);
  }
  return value;
}

const command = process.argv[2];

if (command === 'bootstrap') {
  await bootstrap({
    adminUrl: required('DATABASE_ADMIN_URL'),
    database: required('DATABASE_NAME'),
    ownerPassword: required('OWNER_PASSWORD'),
    appPassword: required('APP_PASSWORD'),
    authPassword: required('AUTH_PASSWORD'),
  });
  console.log('Roles y base de datos preparados.');
} else if (command === 'migrate') {
  const { applied, skipped } = await migrate(required('DATABASE_OWNER_URL'), MIGRATIONS_DIR);
  console.log(`Aplicadas: ${applied.length ? applied.join(', ') : 'ninguna'}. Ya estaban: ${skipped.length}.`);
} else {
  console.error('Comando desconocido. Usa: bootstrap | migrate');
  process.exit(1);
}
