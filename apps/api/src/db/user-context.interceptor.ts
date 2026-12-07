import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import { from, lastValueFrom, type Observable } from 'rxjs';
import type { AuthedRequest } from '../auth/auth.guard.js';
import { DbService } from './db.service.js';

/**
 * Envuelve cada petición autenticada en una transacción con app.user_id
 * (DbService.asUser). Se ejecuta después de AuthGuard, que ya ha puesto
 * el usuario de la sesión en la petición.
 */
@Injectable()
export class UserContextInterceptor implements NestInterceptor {
  constructor(private readonly db: DbService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    if (!request.user) return next.handle(); // rutas públicas: sin acceso a datos
    const userId = request.user.id;
    return from(this.db.asUser(userId, () => lastValueFrom(next.handle(), { defaultValue: undefined })));
  }
}
