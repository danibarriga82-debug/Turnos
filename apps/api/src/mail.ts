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

/** Correo para los mensajes de la consola sin mostrarlo entero: «d***2@gmail.com». */
export function maskEmail(email: string): string {
  const [user = '', domain = ''] = email.split('@');
  return `${user.slice(0, 1)}***${user.length > 1 ? user.slice(-1) : ''}@${domain}`;
}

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
      try {
        await (await transport).sendMail({ from: smtp.from, ...mail });
        console.log(`[correo] Enviado a ${maskEmail(mail.to)}`);
      } catch (error) {
        const reason = (error as { response?: string }).response ?? (error as Error).message;
        console.error(`[correo] No se ha podido enviar a ${maskEmail(mail.to)}: ${reason}`);
        throw error;
      }
    },
  };
}

/**
 * En el servidor, mientras no hay correo (MAIL_DISABLED=true): no envía nada y
 * no escribe el contenido (los códigos para recuperar la contraseña no deben
 * quedar en los registros).
 */
export function createDisabledMailer(): Mailer {
  console.warn('[correo] Desactivado (MAIL_DISABLED=true): no se puede recuperar la contraseña hasta configurar SMTP.');
  return {
    async send(mail) {
      console.warn(`[correo] Sin enviar a ${maskEmail(mail.to)}: el correo está desactivado.`);
      throw new Error('El envío de correo todavía no está disponible');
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
