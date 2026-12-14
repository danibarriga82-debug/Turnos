import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { AccessService, type GroupContext } from './access.js';
import { abbreviations, baseAbbreviation } from './abbreviations.js';
import { DbService } from './db/db.service.js';
import { ZodPipe } from './validation.js';

// Mismas reglas que la tabla shift_types (migración 0007).
const Time = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'hora en formato HH:MM');
const Color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color en formato #rrggbb').transform((c) => c.toLowerCase());
const Name = z.string().trim().min(1).max(40);

const bothOrNone = (v: { startsAt?: string | null; endsAt?: string | null }) =>
  (v.startsAt == null) === (v.endsAt == null);
const HOURS_MESSAGE = { message: 'Pon la hora de inicio y la de fin, o ninguna', path: ['endsAt'] };
// Segundo tramo del horario partido (C1): las dos horas o ninguna, y solo si hay primer tramo.
const secondOk = (v: { startsAt?: string | null; startsAt2?: string | null; endsAt2?: string | null }) =>
  (v.startsAt2 == null) === (v.endsAt2 == null) && (v.startsAt2 == null || v.startsAt != null);
const SECOND_MESSAGE = { message: 'El segundo tramo necesita sus dos horas y un primer tramo', path: ['endsAt2'] };

const CreateInput = z.object({
  kind: z.enum(['shift', 'absence']),
  name: Name,
  color: Color,
  startsAt: Time.nullish(),
  endsAt: Time.nullish(),
  startsAt2: Time.nullish(),
  endsAt2: Time.nullish(),
  isHealth: z.boolean().optional(),
  requestable: z.boolean().optional(),
  annualDays: z.number().int().min(0).max(366).nullable().optional(),
  isNight: z.boolean().optional(),
})
  .refine(bothOrNone, HOURS_MESSAGE)
  .refine(secondOk, SECOND_MESSAGE)
  .refine((v) => v.kind === 'shift' || v.startsAt == null, { message: 'Las ausencias no llevan horas', path: ['startsAt'] })
  .refine((v) => v.kind === 'absence' || !v.isHealth, { message: 'Solo una ausencia puede ser de salud', path: ['isHealth'] });
type CreateInput = z.infer<typeof CreateInput>;

const UpdateInput = z.object({
  name: Name.optional(),
  color: Color.optional(),
  startsAt: Time.nullable().optional(),
  endsAt: Time.nullable().optional(),
  // Si se mandan las horas, se mandan todas: el segundo tramo que falte queda vacío.
  startsAt2: Time.nullable().optional(),
  endsAt2: Time.nullable().optional(),
  isHealth: z.boolean().optional(),
  requestable: z.boolean().optional(),
  annualDays: z.number().int().min(0).max(366).nullable().optional(),
  isNight: z.boolean().optional(),
  archived: z.boolean().optional(),
})
  .refine((v) => (v.startsAt === undefined) === (v.endsAt === undefined) && bothOrNone(v), HOURS_MESSAGE)
  .refine((v) => v.startsAt !== undefined || (v.startsAt2 === undefined && v.endsAt2 === undefined), HOURS_MESSAGE)
  .refine(secondOk, SECOND_MESSAGE);
type UpdateInput = z.infer<typeof UpdateInput>;

export interface ShiftType {
  id: string;
  kind: 'shift' | 'absence';
  name: string;
  color: string;
  startsAt: string | null;
  endsAt: string | null;
  /** Segundo tramo del horario partido (C1). */
  startsAt2: string | null;
  endsAt2: string | null;
  isHealth: boolean;
  /** Los trabajadores lo pueden pedir (R1). */
  requestable: boolean;
  /** Días al año de esta ausencia en el grupo (R3); null, sin saldo. */
  annualDays: number | null;
  /** Turno de noche, para las normas de reparto (R9). */
  isNight: boolean;
  /** Orden de este permiso en las normas de reparto (R9); null, al final. */
  allocationOrder: number | null;
  /** Ausencia de la lista fija (T2): se modifica, pero no se retira. */
  fixed: boolean;
  /** Cuál de la lista fija es (free, post_night, vacation, personal, sick_leave); null en los demás. */
  systemKey: string | null;
  archived: boolean;
  /** Abreviatura para las casillas del cuadrante, distinta de las demás del grupo (V3). */
  abbr: string;
}

export const SHIFT_TYPE_SELECT = `SELECT id, kind, name, color,
  to_char(starts_at, 'HH24:MI') AS "startsAt", to_char(ends_at, 'HH24:MI') AS "endsAt",
  to_char(starts_at2, 'HH24:MI') AS "startsAt2", to_char(ends_at2, 'HH24:MI') AS "endsAt2",
  is_health AS "isHealth", requestable, annual_days AS "annualDays",
  is_night AS "isNight", allocation_order AS "allocationOrder", system_key IS NOT NULL AS fixed, system_key AS "systemKey", archived_at IS NOT NULL AS archived
  FROM shift_types`;

/**
 * Añade a cada tipo su abreviatura (V3), calculada con todos los tipos del
 * grupo para que sea la misma en cualquier pantalla.
 */
export async function withAbbreviations(db: DbService, groupId: string, rows: Omit<ShiftType, 'abbr'>[]): Promise<ShiftType[]> {
  const all = await db.query<{ id: string; name: string }>(
    `SELECT id, name FROM shift_types WHERE group_id = $1 ORDER BY archived_at IS NOT NULL, kind DESC, sort_order, created_at`, [groupId]);
  const abbr = abbreviations(all);
  return rows.map((r) => ({ ...r, abbr: abbr.get(r.id) ?? baseAbbreviation(r.name) }));
}

/** Tipos de turno y de ausencia de un grupo (decisiones B1, T1, T2). */
@Controller('groups/:groupId/shift-types')
export class ShiftTypesController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  /** Los usan todos los miembros del grupo para leer el cuadrante; los retirados solo se listan para los administradores. */
  @Get()
  async list(@Param('groupId', ParseUUIDPipe) groupId: string) {
    const group = await this.access.group(groupId);
    this.requireMemberOrAdmin(group);
    const admin = this.access.can(group, 'group.configure');
    return withAbbreviations(this.db, groupId, await this.db.query<Omit<ShiftType, 'abbr'>>(
      `${SHIFT_TYPE_SELECT} WHERE group_id = $1 AND ($2 OR archived_at IS NULL)
       ORDER BY kind DESC, archived_at IS NOT NULL, sort_order, name`, [groupId, admin]));
  }

  @Post()
  async create(@Param('groupId', ParseUUIDPipe) groupId: string, @Body(new ZodPipe(CreateInput)) body: CreateInput) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'group.configure', 'Solo un administrador configura los turnos del grupo');
    const [row] = await this.db.query<{ id: string }>(
      `INSERT INTO shift_types (organization_id, group_id, kind, name, color, starts_at, ends_at, starts_at2, ends_at2, is_health, requestable, annual_days, is_night, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $9, $10, $8, $11, $12, $13,
               (SELECT coalesce(max(sort_order), 0) + 10 FROM shift_types WHERE group_id = $2 AND kind = $3))
       RETURNING id`,
      [group.organizationId, groupId, body.kind, body.name, body.color, body.startsAt ?? null, body.endsAt ?? null, body.isHealth ?? false,
        body.startsAt2 ?? null, body.endsAt2 ?? null,
        // Un permiso nuevo se puede pedir, salvo que se diga otra cosa o sea de salud.
        body.kind === 'absence' && (body.requestable ?? !body.isHealth), body.kind === 'absence' ? body.annualDays ?? null : null,
        body.kind === 'shift' && (body.isNight ?? false)]);
    return this.get(groupId, row!.id);
  }

  @Patch(':typeId')
  async update(
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('typeId', ParseUUIDPipe) typeId: string,
    @Body(new ZodPipe(UpdateInput)) body: UpdateInput,
  ) {
    const group = await this.access.group(groupId);
    this.access.require(group, 'group.configure', 'Solo un administrador configura los turnos del grupo');
    const current = await this.get(groupId, typeId);
    if (current.kind === 'absence' && body.startsAt != null) {
      throw new BadRequestException('Las ausencias no llevan horas');
    }
    if (current.kind === 'shift' && body.requestable) {
      throw new BadRequestException('Solo se pueden pedir días libres (ausencias), no turnos');
    }
    if (current.kind === 'shift' && body.annualDays != null) {
      throw new BadRequestException('Solo las ausencias llevan días al año');
    }
    if (current.kind === 'absence' && body.isNight) {
      throw new BadRequestException('Solo un turno puede ser de noche');
    }
    if (current.kind === 'shift' && body.isHealth) {
      throw new BadRequestException('Solo una ausencia puede ser de salud');
    }
    const hours = body.startsAt !== undefined;
    await this.db.query(
      `UPDATE shift_types SET
         name = coalesce($3, name),
         color = coalesce($4, color),
         starts_at = CASE WHEN $5 THEN $6::time ELSE starts_at END,
         ends_at   = CASE WHEN $5 THEN $7::time ELSE ends_at END,
         starts_at2 = CASE WHEN $5 THEN $10::time ELSE starts_at2 END,
         ends_at2   = CASE WHEN $5 THEN $11::time ELSE ends_at2 END,
         is_health = coalesce($8, is_health),
         requestable = coalesce($12, requestable),
         annual_days = CASE WHEN $13 THEN $14::smallint ELSE annual_days END,
         is_night = coalesce($15, is_night),
         archived_at = CASE WHEN $9::boolean IS NULL THEN archived_at
                            WHEN $9 THEN coalesce(archived_at, now()) ELSE NULL END
       WHERE id = $1 AND group_id = $2`,
      [typeId, groupId, body.name ?? null, body.color ?? null, hours, body.startsAt ?? null, body.endsAt ?? null,
        body.isHealth ?? null, body.archived ?? null, body.startsAt2 ?? null, body.endsAt2 ?? null, body.requestable ?? null,
        body.annualDays !== undefined, body.annualDays ?? null, body.isNight ?? null]);
    return this.get(groupId, typeId);
  }

  private async get(groupId: string, typeId: string): Promise<ShiftType> {
    const rows = await this.db.query<Omit<ShiftType, 'abbr'>>(`${SHIFT_TYPE_SELECT} WHERE id = $1 AND group_id = $2`, [typeId, groupId]);
    if (rows.length === 0) throw new NotFoundException('Turno o ausencia no encontrado');
    return (await withAbbreviations(this.db, groupId, rows))[0]!;
  }

  private requireMemberOrAdmin(group: GroupContext): void {
    if (!group.actor.membership?.active && !this.access.can(group, 'group.configure')) {
      throw new ForbiddenException('No perteneces a este grupo');
    }
  }
}
