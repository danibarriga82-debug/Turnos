import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.js';

const base = {
  NODE_ENV: 'production', DATABASE_APP_URL: 'postgres://a', DATABASE_AUTH_URL: 'postgres://b',
  BETTER_AUTH_SECRET: 'x'.repeat(40), BETTER_AUTH_URL: 'https://api.ejemplo.es',
};

test('en producción sin correo no arranca, salvo con MAIL_DISABLED=true', () => {
  assert.throws(() => loadConfig(base), /MAIL_DISABLED/);
  const config = loadConfig({ ...base, MAIL_DISABLED: 'true' });
  assert.equal(config.mailDisabled, true);
  assert.equal(config.smtp, undefined);
  const withMail = loadConfig({ ...base, MAIL_DISABLED: 'true', SMTP_USER: 'turnia@ejemplo.es', SMTP_PASSWORD: 'clave' });
  assert.equal(withMail.mailDisabled, undefined);
  assert.equal(withMail.smtp?.user, 'turnia@ejemplo.es');
});
