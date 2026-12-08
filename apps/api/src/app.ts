import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import { AppModule } from './app.module.js';
import { AUTH, type Auth } from './auth/auth.js';
import type { ApiConfig } from './config.js';
import type { Mailer } from './mail.js';

/** Crea la aplicación sin arrancarla (la usan main.ts y las pruebas). */
export async function createApp(
  config: ApiConfig, options: { logger?: false; mailer?: Mailer } = {},
): Promise<NestExpressApplication> {
  const { mailer, ...nestOptions } = options;
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config, mailer), nestOptions);

  // Better Auth atiende /api/auth/* (alta, inicio y cierre de sesión...).
  // Se registra antes de que Nest añada su lector de JSON, porque Better Auth
  // necesita leer el cuerpo de la petición por sí mismo.
  const auth = app.get<Auth>(AUTH);
  app.getHttpAdapter().getInstance().all('/api/auth/*splat', toNodeHandler(auth));

  app.enableShutdownHooks();
  return app;
}
