import { Inject, Module, type DynamicModule, type OnApplicationShutdown } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import pg from 'pg';
import { AUTH, createAuth } from './auth/auth.js';
import { AuthGuard } from './auth/auth.guard.js';
import { API_CONFIG, type ApiConfig } from './config.js';
import { AccessService } from './access.js';
import { HealthController, MeController, OrganizationsController } from './controllers.js';
import { GroupsController } from './groups.controller.js';
import { HolidaysController } from './holidays.controller.js';
import { InvitationsController } from './invitations.controller.js';
import { PatternsController } from './patterns.controller.js';
import { AllocationController } from './allocation.js';
import { BalancesController } from './balances.controller.js';
import { MemberProfileController, ProfileController } from './profile.controller.js';
import { NotificationsController } from './notifications.controller.js';
import { HistoryController } from './history.controller.js';
import { SwapsController } from './swaps.controller.js';
import { RequestsController } from './requests.controller.js';
import { RosterController } from './roster.controller.js';
import { MemberSummaryController, PlaceholderSummaryController } from './summary.controller.js';
import { ShiftTypesController } from './shift-types.controller.js';
import { PushService, PushTokenController } from './push.js';
import { CalendarController } from './calendar.js';
import { MAILER, createConsoleMailer, createDisabledMailer, createSmtpMailer, type Mailer } from './mail.js';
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

  /** `mailer` permite a las pruebas leer los correos en lugar de enviarlos. */
  static forRoot(config: ApiConfig, mailer?: Mailer): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, MeController, OrganizationsController, GroupsController, InvitationsController, ShiftTypesController, RosterController, PatternsController, HolidaysController, RequestsController, BalancesController, AllocationController, SwapsController, HistoryController, NotificationsController, ProfileController, MemberProfileController, MemberSummaryController, PlaceholderSummaryController, PushTokenController, CalendarController],
      providers: [
        { provide: API_CONFIG, useValue: config },
        // Dos conexiones separadas, con roles distintos (ADR 0002 y 0004).
        { provide: APP_POOL, useFactory: () => new pg.Pool({ connectionString: config.databaseAppUrl }) },
        { provide: AUTH_POOL, useFactory: () => new pg.Pool({ connectionString: config.databaseAuthUrl }) },
        {
          provide: MAILER,
          useValue: mailer ?? (config.smtp ? createSmtpMailer(config.smtp) : config.mailDisabled ? createDisabledMailer() : createConsoleMailer()),
        },
        {
          provide: AUTH, inject: [AUTH_POOL, MAILER],
          useFactory: (pool: pg.Pool, m: Mailer) => createAuth(config, pool, m),
        },
        DbService,
        AccessService,
        PushService,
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
