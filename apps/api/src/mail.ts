import type { SmtpConfig } from './config.js';

/** Un correo de texto sencillo. */
export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Envía correos. En las pruebas se sustituye por uno que solo los guarda. */
export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export const MAILER = Symbol('MAILER');

/**
 * Envía por SMTP (Gmail con una contraseña de aplicación, ver .env.example).
 * nodemailer se carga solo si hay correo configurado.
 */
export function createSmtpMailer(smtp: SmtpConfig): Mailer {
  const transport = import('nodemailer').then(({ default: nodemailer }) =>
    nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.port === 465,
      auth: { user: smtp.user, pass: smtp.password },
    }));
  return {
    async send(mail) {
      await (await transport).sendMail({ from: smtp.from, ...mail });
    },
  };
}

/**
 * Sin correo configurado (solo en desarrollo): escribe el correo en la
 * consola del servidor, para poder probar sin cuenta de Gmail.
 */
export function createConsoleMailer(): Mailer {
  return {
    async send(mail) {
      console.log(`\n[correo sin enviar: falta SMTP_USER en .env]\nPara: ${mail.to}\nAsunto: ${mail.subject}\n\n${mail.text}\n`);
    },
  };
}
