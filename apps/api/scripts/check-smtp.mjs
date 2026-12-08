// Comprueba que la API puede conectar con el servidor de correo de .env,
// sin enviar nada ni mostrar la contraseña.
// Uso (desde la raíz): pnpm --filter @turnos/api check:smtp
import nodemailer from 'nodemailer';

const { SMTP_USER, SMTP_PASSWORD, SMTP_HOST = 'smtp.gmail.com', SMTP_PORT = '465' } = process.env;
if (!SMTP_USER || !SMTP_PASSWORD) {
  console.error('Faltan SMTP_USER o SMTP_PASSWORD en .env');
  process.exit(1);
}

const port = Number(SMTP_PORT);
const transport = nodemailer.createTransport({
  host: SMTP_HOST, port, secure: port === 465, auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
});

try {
  await transport.verify();
  console.log(`Correo configurado: ${SMTP_USER} conecta con ${SMTP_HOST}.`);
} catch (error) {
  console.error(`No conecta con ${SMTP_HOST} como ${SMTP_USER}: ${error.response ?? error.message}`);
  process.exit(1);
}
