import {
  Inject, Injectable, SetMetadata, UnauthorizedException, createParamDecorator,
  type CanActivate, type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { AUTH, type Auth, type SessionUser } from './auth.js';

export type AuthedRequest = Request & { user?: SessionUser };

const IS_PUBLIC = 'turnos:public';
/** Marca una ruta como pública (sin sesión). Por defecto, todas exigen sesión. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Usuario de la sesión, en un controlador: `@CurrentUser() user: SessionUser`. */
export const CurrentUser = createParamDecorator((_: unknown, context: ExecutionContext): SessionUser => {
  const user = context.switchToHttp().getRequest<AuthedRequest>().user;
  if (!user) throw new UnauthorizedException();
  return user;
});

/** Exige una sesión válida de Better Auth (cookie o la cabecera que envía la app). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AUTH) private readonly auth: Auth,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    if (!session) throw new UnauthorizedException('Inicia sesión para continuar');

    request.user = { id: session.user.id, email: session.user.email, name: session.user.name };
    return true;
  }
}
