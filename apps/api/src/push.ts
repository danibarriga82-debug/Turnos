import { Body, Controller, Delete, HttpCode, Inject, Injectable, Logger, Put, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import pg from 'pg';
import { z } from 'zod';
import { API_CONFIG, type ApiConfig } from './config.js';
import { APP_POOL, DbService } from './db/db.service.js';
import { ZodPipe } from './validation.js';

/** Un aviso para el móvil, ya listo para mandar. */
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  /** Lo que abre al tocarlo. */
  data: { groupId: string; link: string; day: string | null };
}

/** Lo que dice el servicio de cada aviso: si el móvil ya no existe, se olvida. */
export type PushResult = { ok: true } | { ok: false; deviceGone: boolean };
export type PushSender = (messages: PushMessage[]) => Promise<PushResult[]>;

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

/** Manda los avisos por el servicio de Expo, de 100 en 100. */
export const expoPushSender: PushSender = async (messages) => {
  const results: PushResult[] = [];
  for (let i = 0; i < messages.length; i += 100) {
    const batch = messages.slice(i, i + 100);
    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(batch.map((m) => ({ ...m, sound: 'default' }))),
    });
    if (!res.ok) throw new Error(`El servicio de avisos respondió ${res.status}`);
    const json = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
    batch.forEach((_, k) => {
      const ticket = json.data?.[k];
      results.push(ticket?.status === 'ok' ? { ok: true } : { ok: false, deviceGone: ticket?.details?.error === 'DeviceNotRegistered' });
    });
  }
  return results;
};

/**
 * Avisos en el móvil (N2): cada pocos segundos recoge los avisos nuevos de la
 * app y los manda al móvil de cada persona.
 */
@Injectable()
export class PushService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Avisos');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(@Inject(APP_POOL) private readonly pool: pg.Pool, @Inject(API_CONFIG) private readonly config: ApiConfig) {}

  onModuleInit() {
    if (!this.config.pushEnabled) return;
    this.timer = setInterval(() => void this.flush().catch((e) => this.logger.warn(String(e))), 15_000);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Manda lo pendiente. Devuelve cuántos avisos se han mandado. */
  async flush(send: PushSender = expoPushSender): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const { rows } = await this.pool.query<{ token: string; title: string; body: string; group_id: string; link: string; day: string | null }>(
        'SELECT * FROM app.claim_pushes()');
      if (rows.length === 0) return 0;
      const messages = rows.map((r): PushMessage => ({
        to: r.token, title: r.title, body: r.body, data: { groupId: r.group_id, link: r.link, day: r.day },
      }));
      const results = await send(messages);
      await Promise.all(results.map((r, i) =>
        !r.ok && r.deviceGone ? this.pool.query('SELECT app.drop_push_token($1)', [messages[i]!.to]) : undefined));
      return results.filter((r) => r.ok).length;
    } finally {
      this.running = false;
    }
  }
}

const TokenInput = z.object({ token: z.string().trim().min(10).max(300) });
type TokenInput = z.infer<typeof TokenInput>;

/** El móvil de la persona, para mandarle los avisos (N2). */
@Controller('me/push-token')
export class PushTokenController {
  constructor(private readonly db: DbService) {}

  @Put()
  @HttpCode(204)
  async register(@Body(new ZodPipe(TokenInput)) body: TokenInput) {
    await this.db.query('SELECT app.register_push_token($1)', [body.token]);
  }

  /** Al cerrar sesión en el móvil, deja de recibir los avisos. */
  @Delete()
  @HttpCode(204)
  async unregister(@Body(new ZodPipe(TokenInput)) body: TokenInput) {
    await this.db.query('SELECT app.unregister_push_token($1)', [body.token]);
  }
}
