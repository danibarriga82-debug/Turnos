import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { z } from 'zod';
import { AccessService } from './access.js';
import { DbService } from './db/db.service.js';
import { ZodPipe } from './validation.js';

const Optional = (max: number) => z.string().trim().max(max).nullable().optional()
  .transform((v) => (v ? v : null));
const ProfileInput = z.object({
  name: z.string().trim().min(1).max(120),
  position: Optional(80),
  badgeNumber: Optional(40),
  startDate: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, 'día en formato AAAA-MM-DD').nullable().optional()
    .transform((v) => v ?? null),
});
type ProfileInput = z.infer<typeof ProfileInput>;
/** Una foto JPEG en base64, ya reducida por la app. */
const PhotoInput = z.object({ image: z.string().min(100).max(420_000) });
type PhotoInput = z.infer<typeof PhotoInput>;

/** Perfil de una persona (U1). */
export interface Profile {
  id: string;
  name: string;
  email: string;
  position: string | null;
  badgeNumber: string | null;
  startDate: string | null;
  /** data:image/jpeg;base64,... o null. */
  photo: string | null;
}

/** Foto como data URL, para mostrarla directamente en la app. */
export function photoUrl(photo: Buffer | null | undefined): string | null {
  return photo ? `data:image/jpeg;base64,${photo.toString('base64')}` : null;
}

/** Comprueba que es una foto JPEG de tamaño razonable y la devuelve en bytes. */
export function jpeg(body: PhotoInput): Buffer {
  const bytes = Buffer.from(body.image.replace(/^data:image\/jpeg;base64,/, ''), 'base64');
  if (bytes.length < 100 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new BadRequestException('La foto tiene que ser una imagen JPEG');
  }
  if (bytes.length > 300_000) throw new BadRequestException('La foto es demasiado grande');
  return bytes;
}

const PROFILE = `SELECT u.id, u.display_name AS name, u.email, p.position, p.badge_number AS "badgeNumber",
    to_char(p.start_date, 'YYYY-MM-DD') AS "startDate", ph.photo
  FROM users u
  LEFT JOIN profiles p ON p.user_id = u.id
  LEFT JOIN user_photos ph ON ph.user_id = u.id`;

/** Mi perfil: lo ve y lo edita la propia persona. */
@Controller('me')
export class ProfileController {
  constructor(private readonly db: DbService) {}

  @Get('profile')
  async get(): Promise<Profile> {
    return toProfile((await this.db.query(`${PROFILE} WHERE u.id = app.current_user_id()`))[0]);
  }

  @Put('profile')
  async update(@Body(new ZodPipe(ProfileInput)) body: ProfileInput): Promise<Profile> {
    await this.db.query('UPDATE users SET display_name = $1 WHERE id = app.current_user_id()', [body.name]);
    await this.db.query(
      `INSERT INTO profiles (user_id, position, badge_number, start_date, updated_at)
       VALUES (app.current_user_id(), $1, $2, $3::date, now())
       ON CONFLICT (user_id) DO UPDATE SET position = $1, badge_number = $2, start_date = $3::date, updated_at = now()`,
      [body.position, body.badgeNumber, body.startDate]);
    return this.get();
  }

  @Put('photo')
  async setPhoto(@Body(new ZodPipe(PhotoInput)) body: PhotoInput): Promise<Profile> {
    await this.db.query(
      `INSERT INTO user_photos (user_id, photo) VALUES (app.current_user_id(), $1)
       ON CONFLICT (user_id) DO UPDATE SET photo = $1, updated_at = now()`, [jpeg(body)]);
    return this.get();
  }

  @Delete('photo')
  async removePhoto(): Promise<Profile> {
    await this.db.query('DELETE FROM user_photos WHERE user_id = app.current_user_id()');
    return this.get();
  }

  /**
   * Borrar mi cuenta (A7): se borran los datos personales y se cierran las
   * sesiones; lo hecho en los grupos queda como «Persona eliminada».
   * Si es el único administrador de una organización, responde 409.
   */
  @Delete()
  @HttpCode(204)
  async deleteAccount(): Promise<void> {
    await this.db.query('SELECT app.delete_my_account()');
  }
}

/** El perfil de un miembro: solo para quien lo administra (o él mismo). */
@Controller('groups/:groupId/members/:userId/profile')
export class MemberProfileController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  @Get()
  async get(@Param('groupId', ParseUUIDPipe) groupId: string, @Param('userId', ParseUUIDPipe) userId: string) {
    await this.access.group(groupId);
    const [row] = await this.db.query<Record<string, unknown> & {
      allowed: boolean; joinedAt: string; role: string; organizationId: string; orgAdmin: boolean; canManageOrganization: boolean; canRemove: boolean;
    }>(
      `${PROFILE.replace('FROM users u', `, (u.id = app.current_user_id() OR app.administers_user(u.id)) AS allowed,
          to_char(m.joined_at, 'YYYY-MM-DD') AS "joinedAt", m.role,
          m.organization_id AS "organizationId", (o.role = 'org_admin') AS "orgAdmin",
          app.is_org_admin(m.organization_id) AS "canManageOrganization",
          (u.id <> app.current_user_id() AND app.is_admin_of_group($1)
            AND (o.role <> 'org_admin' OR app.is_org_admin(m.organization_id))) AS "canRemove"
        FROM users u JOIN group_memberships m ON m.user_id = u.id AND m.group_id = $1 AND m.left_at IS NULL
        JOIN organization_memberships o ON o.organization_id = m.organization_id AND o.user_id = u.id`)}
        WHERE u.id = $2`, [groupId, userId]);
    if (!row?.allowed) throw new NotFoundException('Perfil no encontrado');
    return {
      ...toProfile(row), joinedAt: row.joinedAt, role: row.role,
      // Para nombrar administradores de la organización (A8).
      organizationId: row.organizationId, orgAdmin: row.orgAdmin, canManageOrganization: row.canManageOrganization,
      // Para quitarla del grupo (A9).
      canRemove: row.canRemove,
    };
  }
}

function toProfile(row: Record<string, unknown> | undefined): Profile {
  if (!row) throw new NotFoundException('Perfil no encontrado');
  const { photo, allowed: _allowed, joinedAt: _joined, role: _role, organizationId: _org, orgAdmin: _orgAdmin, canManageOrganization: _manage, canRemove: _remove, ...rest } = row as Record<string, unknown> & { photo: Buffer | null };
  return { ...(rest as Omit<Profile, 'photo'>), photo: photoUrl(photo) };
}
