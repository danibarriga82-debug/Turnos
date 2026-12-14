import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { z } from 'zod';
import { DbService } from './db/db.service.js';
import { ZodPipe } from './validation.js';

const ReadInput = z.object({
  /** Los que se marcan como leídos; sin ellos, todos. */
  ids: z.array(z.uuid()).max(200).optional(),
});
type ReadInput = z.infer<typeof ReadInput>;

/** Un aviso (N1): de una solicitud, un intercambio, un cambio de cuadrante o alguien que pide entrar en el grupo. */
export interface AppNotification {
  id: string;
  groupId: string;
  kind: 'request' | 'swap' | 'roster' | 'join';
  title: string;
  body: string;
  link: 'solicitudes' | 'intercambios' | 'cuadrante' | 'requests';
  /** Primer día cambiado, en los de cuadrante: para abrirlo en esa fecha. */
  day: string | null;
  read: boolean;
  createdAt: string;
}

/** Avisos de la persona, de todos sus grupos. Cada uno ve solo los suyos (RLS). */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly db: DbService) {}

  @Get()
  async list() {
    const items = await this.db.query<AppNotification>(
      `SELECT id, group_id AS "groupId", kind, title, body, link, to_char(days[1], 'YYYY-MM-DD') AS day,
              read_at IS NOT NULL AS read, created_at AS "createdAt"
         FROM notifications ORDER BY created_at DESC LIMIT 50`);
    const [count] = await this.db.query<{ n: number }>('SELECT count(*)::int AS n FROM notifications WHERE read_at IS NULL');
    return { unread: count!.n, items };
  }

  @Post('read')
  @HttpCode(200)
  async read(@Body(new ZodPipe(ReadInput)) body: ReadInput) {
    await this.db.query(
      'UPDATE notifications SET read_at = now() WHERE read_at IS NULL AND ($1::uuid[] IS NULL OR id = ANY ($1))',
      [body.ids ?? null]);
    return this.list();
  }
}
