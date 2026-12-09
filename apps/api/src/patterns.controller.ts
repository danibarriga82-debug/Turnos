import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { AccessService } from './access.js';
import { DbService } from './db/db.service.js';
import { ZodPipe } from './validation.js';

const Day = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, 'día en formato AAAA-MM-DD');
const Name = z.string().trim().min(1).max(40);
const Steps = z.array(z.uuid()).min(1).max(366);

const CreateInput = z.object({ name: Name, steps: Steps });
type CreateInput = z.infer<typeof CreateInput>;
const UpdateInput = z.object({ name: Name.optional(), steps: Steps.optional(), archived: z.literal(true).optional() });
type UpdateInput = z.infer<typeof UpdateInput>;

/** A quién se aplica (P3): el «Turno del grupo», una persona o un empleado ficticio. */
const Target = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('group') }),
  z.object({ kind: z.literal('user'), id: z.uuid() }),
  z.object({ kind: z.literal('placeholder'), id: z.uuid() }),
]);
const ApplyInput = z.object({ target: Target, from: Day, to: Day, keepManual: z.boolean().default(true) });
type ApplyInput = z.infer<typeof ApplyInput>;

export interface Pattern { id: string; name: string; steps: string[] }

/** Ciclos que se repiten en bucle (decisiones P1 a P4). Solo para administradores. */
@Controller('groups/:groupId/patterns')
export class PatternsController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  @Get()
  async list(@Param('groupId', ParseUUIDPipe) groupId: string) {
    await this.requireEditor(groupId);
    return this.db.query<Pattern>(
      `SELECT id, name, steps FROM roster_patterns WHERE group_id = $1 AND archived_at IS NULL ORDER BY lower(name)`, [groupId]);
  }

  @Post()
  async create(@Param('groupId', ParseUUIDPipe) groupId: string, @Body(new ZodPipe(CreateInput)) body: CreateInput) {
    const group = await this.requireEditor(groupId);
    const [row] = await this.db.query<Pattern>(
      `INSERT INTO roster_patterns (organization_id, group_id, name, steps) VALUES ($1, $2, $3, $4::uuid[])
       RETURNING id, name, steps`, [group.organizationId, groupId, body.name, body.steps]);
    return row;
  }

  @Patch(':patternId')
  async update(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('patternId', ParseUUIDPipe) patternId: string,
    @Body(new ZodPipe(UpdateInput)) body: UpdateInput,
  ) {
    await this.requireEditor(groupId);
    const [row] = await this.db.query<Pattern>(
      `UPDATE roster_patterns SET name = coalesce($3, name), steps = coalesce($4::uuid[], steps),
              archived_at = CASE WHEN $5 THEN coalesce(archived_at, now()) ELSE archived_at END
        WHERE id = $1 AND group_id = $2 AND archived_at IS NULL
        RETURNING id, name, steps`, [patternId, groupId, body.name ?? null, body.steps ?? null, body.archived === true]);
    if (!row) throw new NotFoundException('Ciclo no encontrado');
    return row;
  }

  /** Antes de aplicar: cuántos días del periodo tienen algo cambiado a mano (P2). */
  @Post(':patternId/preview')
  @HttpCode(200)
  async preview(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('patternId', ParseUUIDPipe) patternId: string,
    @Body(new ZodPipe(ApplyInput)) body: ApplyInput,
  ) {
    await this.requireEditor(groupId);
    const [row] = await this.db.query<{ conflicts: number }>(
      `SELECT app.pattern_conflicts(p.id, $3, $4, $5::date, $6::date) AS conflicts
         FROM roster_patterns p WHERE p.id = $1 AND p.group_id = $2`, [patternId, groupId, ...this.args(body)]);
    if (!row) throw new NotFoundException('Ciclo no encontrado');
    return { conflicts: row.conflicts };
  }

  /** Rellena el periodo con el ciclo. keepManual: respetar los días cambiados a mano (P2). */
  @Post(':patternId/apply')
  @HttpCode(200)
  async apply(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('patternId', ParseUUIDPipe) patternId: string,
    @Body(new ZodPipe(ApplyInput)) body: ApplyInput,
  ) {
    await this.requireEditor(groupId);
    const [row] = await this.db.query<{ filled: number }>(
      `SELECT app.apply_pattern(p.id, $3, $4, $5::date, $6::date, $7) AS filled
         FROM roster_patterns p WHERE p.id = $1 AND p.group_id = $2`, [patternId, groupId, ...this.args(body), body.keepManual]);
    if (!row) throw new NotFoundException('Ciclo no encontrado');
    return { filled: row.filled };
  }

  private args(body: ApplyInput): [string | null, string | null, string, string] {
    const user = body.target.kind === 'user' ? body.target.id : null;
    const placeholder = body.target.kind === 'placeholder' ? body.target.id : null;
    return [user, placeholder, body.from, body.to];
  }

  private async requireEditor(groupId: string) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'roster.generate', 'Solo un administrador gestiona los ciclos');
    return group;
  }
}
