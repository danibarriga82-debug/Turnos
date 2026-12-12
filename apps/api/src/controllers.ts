import { Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import type { OrganizationRole } from '@turnos/domain';
import { AccessService } from './access.js';
import { CurrentUser, Public } from './auth/auth.guard.js';
import type { SessionUser } from './auth/auth.js';
import { DbService } from './db/db.service.js';
import { photoUrl, jpeg } from './profile.controller.js';
import { NameInput, ZodPipe } from './validation.js';
import { z } from 'zod';

const PhotoInput = z.object({ image: z.string().min(100).max(420_000) });
type PhotoInput = z.infer<typeof PhotoInput>;
/** Al crear un grupo: si quien lo crea también trabaja en él (A10; por defecto, sí). */
const GroupInput = NameInput.extend({ iWork: z.boolean().default(true) });
type GroupInput = z.infer<typeof GroupInput>;
const AdminInput = z.object({ admin: z.boolean() });
type AdminInput = z.infer<typeof AdminInput>;

@Controller()
export class HealthController {
  @Public()
  @Get('health')
  health() {
    return { status: 'ok' };
  }
}

interface OrganizationRow { id: string; name: string; role: OrganizationRole; photo: string | null }

/** Organizaciones de la persona, con su foto (U2). */
const MY_ORGANIZATIONS = `SELECT o.id, o.name, m.role, ph.photo
    FROM organizations o
    JOIN organization_memberships m ON m.organization_id = o.id AND m.user_id = app.current_user_id()
    -- Quien ya no está en ningún grupo de la organización deja de verla (A9).
     AND (m.role = 'org_admin' OR EXISTS (SELECT 1 FROM group_memberships g
           WHERE g.organization_id = o.id AND g.user_id = m.user_id AND g.left_at IS NULL))
    LEFT JOIN organization_photos ph ON ph.organization_id = o.id
   ORDER BY o.name`;
const withPhoto = (rows: (Omit<OrganizationRow, 'photo'> & { photo: Buffer | null })[]): OrganizationRow[] =>
  rows.map((r) => ({ ...r, photo: photoUrl(r.photo) }));

@Controller('me')
export class MeController {
  constructor(private readonly db: DbService) {}

  /** Datos de la persona y organizaciones a las que pertenece. */
  @Get()
  async me(@CurrentUser() user: SessionUser) {
    const organizations = withPhoto(await this.db.query(MY_ORGANIZATIONS));
    // El nombre, de la base de datos: la sesión puede guardar el de antes de cambiarlo (U1).
    const [row] = await this.db.query<{ name: string; photo: Buffer | null }>(
      `SELECT u.display_name AS name, ph.photo FROM users u LEFT JOIN user_photos ph ON ph.user_id = u.id
        WHERE u.id = app.current_user_id()`);
    return { id: user.id, email: user.email, name: row?.name ?? user.name, photo: photoUrl(row?.photo), organizations };
  }
}

@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  @Get()
  async list() {
    return withPhoto(await this.db.query(MY_ORGANIZATIONS));
  }

  /** Foto de la organización (U2): la ven sus miembros; la pone su administrador. */
  @Put(':orgId/photo')
  async setPhoto(@Param('orgId', ParseUUIDPipe) orgId: string, @Body(new ZodPipe(PhotoInput)) body: PhotoInput) {
    const actor = await this.access.organizationActor(orgId);
    this.access.require(actor, 'organization.delete', 'Solo el administrador de la organización cambia su foto');
    const bytes = jpeg(body);
    await this.db.query(
      `INSERT INTO organization_photos (organization_id, photo) VALUES ($1, $2)
       ON CONFLICT (organization_id) DO UPDATE SET photo = $2, updated_at = now()`, [orgId, bytes]);
    return { photo: photoUrl(bytes) };
  }

  @Delete(':orgId/photo')
  async removePhoto(@Param('orgId', ParseUUIDPipe) orgId: string) {
    const actor = await this.access.organizationActor(orgId);
    this.access.require(actor, 'organization.delete', 'Solo el administrador de la organización cambia su foto');
    await this.db.query('DELETE FROM organization_photos WHERE organization_id = $1', [orgId]);
    return { photo: null };
  }

  /** Alta en autoservicio (decisión A3): quien la crea queda como administrador. */
  @Post()
  async create(@Body(new ZodPipe(NameInput)) body: NameInput) {
    const [row] = await this.db.query<{ id: string }>('SELECT app.create_organization($1) AS id', [body.name]);
    return { id: row?.id, name: body.name, role: 'org_admin' as const };
  }

  /**
   * Borrar la organización (A6): solo su administrador. Se borra con sus
   * miembros, sus grupos y todo lo de ellos; queda el registro de auditoría.
   * No se puede deshacer.
   */
  @Delete(':orgId')
  async remove(@Param('orgId', ParseUUIDPipe) orgId: string) {
    const actor = await this.access.organizationActor(orgId);
    this.access.require(actor, 'organization.delete', 'Solo el administrador de la organización puede borrarla');
    const rows = await this.db.query('DELETE FROM organizations WHERE id = $1 RETURNING id', [orgId]);
    if (rows.length === 0) throw new NotFoundException('Organización no encontrada');
    return { deleted: true };
  }

  /**
   * Nombrar a otro administrador de la organización o quitarle el papel (A8).
   * Siempre queda al menos uno.
   */
  @Put(':orgId/admins/:userId')
  async setAdmin(
    @Param('orgId', ParseUUIDPipe) orgId: string, @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ZodPipe(AdminInput)) body: AdminInput,
  ) {
    await this.access.organizationActor(orgId);
    await this.db.query('SELECT app.set_org_admin($1, $2, $3)', [orgId, userId, body.admin]);
    return { userId, orgAdmin: body.admin };
  }

  @Get(':orgId/groups')
  async groups(@Param('orgId', ParseUUIDPipe) orgId: string) {
    await this.access.organizationActor(orgId);
    return this.db.query<{ id: string; name: string }>(
      'SELECT id, name FROM groups WHERE organization_id = $1 ORDER BY name', [orgId]);
  }

  @Post(':orgId/groups')
  async createGroup(@Param('orgId', ParseUUIDPipe) orgId: string, @Body(new ZodPipe(GroupInput)) body: GroupInput) {
    const actor = await this.access.organizationActor(orgId);
    this.access.require(actor, 'group.create', 'Solo el administrador de la organización crea grupos');
    const [group] = await this.db.query<{ id: string; name: string }>(
      'INSERT INTO groups (organization_id, name) VALUES ($1, $2) RETURNING id, name', [orgId, body.name]);
    // Quien lo crea, por norma general, también trabaja en él (A10).
    if (body.iWork) await this.db.query('SELECT app.set_i_work($1, true)', [group!.id]);
    return group;
  }
}
