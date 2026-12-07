import {
  Body, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Post,
} from '@nestjs/common';
import { can, type Actor, type OrganizationRole } from '@turnos/domain';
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

// Las acciones de organización no dependen de la configuración de un grupo.
const NO_GROUP_SETTINGS = { collectiveCalendarVisibleToWorkers: false };

@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly db: DbService) {}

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

  @Get(':orgId/groups')
  async groups(@Param('orgId', ParseUUIDPipe) orgId: string) {
    await this.actorIn(orgId);
    return this.db.query<{ id: string; name: string }>(
      'SELECT id, name FROM groups WHERE organization_id = $1 ORDER BY name', [orgId]);
  }

  @Post(':orgId/groups')
  async createGroup(@Param('orgId', ParseUUIDPipe) orgId: string, @Body(new ZodPipe(NameInput)) body: NameInput) {
    const actor = await this.actorIn(orgId);
    if (!can(actor, 'group.create', NO_GROUP_SETTINGS)) {
      throw new ForbiddenException('Solo el administrador de la organización crea grupos');
    }
    const [group] = await this.db.query<{ id: string; name: string }>(
      'INSERT INTO groups (organization_id, name) VALUES ($1, $2) RETURNING id, name', [orgId, body.name]);
    return group;
  }

  /**
   * Papel de la persona en la organización. Si no pertenece, responde 404:
   * no se revela si una organización ajena existe.
   */
  private async actorIn(orgId: string): Promise<Actor> {
    const [row] = await this.db.query<{ role: OrganizationRole }>(
      'SELECT role FROM organization_memberships WHERE organization_id = $1 AND user_id = app.current_user_id()', [orgId]);
    if (!row) throw new NotFoundException('Organización no encontrada');
    return { organizationRole: row.role, membership: null };
  }
}
