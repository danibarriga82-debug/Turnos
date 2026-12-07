import { Inject, Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import pg from 'pg';
import { AUTH, createAuth } from './auth/auth.js';
import { AuthGuard } from './auth/auth.guard.js';
import { API_CONFIG, type ApiConfig } from './config.js';
import { AccessService } from './access.js';
import { HealthController, MeController, OrganizationsController } from './controllers.js';
import { GroupsController } from './groups.controller.js';
import { InvitationsController } from './invitations.controller.js';
import { APP_POOL, DbService } from './db/db.service.js';
import { PgExceptionFilter } from './db/pg-exception.filter.js';
import { UserContextInterceptor } from './db/user-context.interceptor.js';

const AUTH_POOL = Symbol('AUTH_POOL');

@Module({})
export class AppModule implements OnApplicationShutdown {
  constructor(
    @Inject(APP_POOL) private readonly appPool: pg.Pool,
    @Inject(AUTH_POOL) private readonly authPool: pg.Pool,
  ) {}

  static forRoot(config: ApiConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, MeController, OrganizationsController, GroupsController, InvitationsController],
      providers: [
        { provide: API_CONFIG, useValue: config },
        // Dos conexiones separadas, con roles distintos (ADR 0002 y 0004).
        { provide: APP_POOL, useFactory: () => new pg.Pool({ connectionString: config.databaseAppUrl }) },
        { provide: AUTH_POOL, useFactory: () => new pg.Pool({ connectionString: config.databaseAuthUrl }) },
        { provide: AUTH, inject: [AUTH_POOL], useFactory: (pool: pg.Pool) => createAuth(config, pool) },
        DbService,
        AccessService,
        // Orden en cada petición: AuthGuard (¿quién es?) → UserContextInterceptor (transacción con app.user_id).
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_INTERCEPTOR, useClass: UserContextInterceptor },
        { provide: APP_FILTER, useClass: PgExceptionFilter },
      ],
    };
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all([this.appPool.end(), this.authPool.end()]);
  }
}
