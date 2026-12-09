import { Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import type { OrganizationRole } from '@turnos/domain';
import { AccessService } from './access.js';
import { CurrentUser, Public } from './auth/auth.guard.js';
import type { SessionUser } from './auth/auth.js';
import { DbService } from './db/db.service.js';
import { NameInput, ZodPipe } from './validation.js';

@Controller()
export class HealthController {
  @Public()
  @Get('health')
  health() {
    return { status: 'ok' };
  }
}

interface OrganizationRow { id: string; name: string; role: OrganizationRole }

@Controller('me')
export class MeController {
  constructor(private readonly db: DbService) {}

  /** Datos de la persona y organizaciones a las que pertenece. */
  @Get()
  async me(@CurrentUser() user: SessionUser) {
    const organizations = await this.db.query<OrganizationRow>(
      `SELECT o.id, o.name, m.role
         FROM organizations o
         JOIN organization_memberships m ON m.organization_id = o.id AND m.user_id = app.current_user_id()
        ORDER BY o.name`);
    return { id: user.id, email: user.email, name: user.name, organizations };
  }
}

@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly db: DbService, private readonly access: AccessService) {}

  @Get()
  list() {
    return this.db.query<OrganizationRow>(
      `SELECT o.id, o.name, m.role
         FROM organizations o
         JOIN organization_memberships m ON m.organization_id = o.id AND m.user_id = app.current_user_id()
        ORDER BY o.name`);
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

  @Get(':orgId/groups')
  async groups(@Param('orgId', ParseUUIDPipe) orgId: string) {
    await this.access.organizationActor(orgId);
    return this.db.query<{ id: string; name: string }>(
      'SELECT id, name FROM groups WHERE organization_id = $1 ORDER BY name', [orgId]);
  }

  @Post(':orgId/groups')
  async createGroup(@Param('orgId', ParseUUIDPipe) orgId: string, @Body(new ZodPipe(NameInput)) body: NameInput) {
    const actor = await this.access.organizationActor(orgId);
    this.access.require(actor, 'group.create', 'Solo el administrador de la organización crea grupos');
    const [group] = await this.db.query<{ id: string; name: string }>(
      'INSERT INTO groups (organization_id, name) VALUES ($1, $2) RETURNING id, name', [orgId, body.name]);
    return group;
  }
}
