import { Catch, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import pg from 'pg';

// Códigos de error de PostgreSQL que traducimos a respuestas HTTP.
const STATUS_BY_CODE: Record<string, number> = {
  '42501': 403, // insufficient_privilege: Row-Level Security o permisos
  '23505': 409, // unique_violation
  '23503': 400, // foreign_key_violation
  '23514': 400, // check_violation
  '22P02': 400, // invalid_text_representation (p. ej. UUID mal formado)
  '22001': 400, // string_data_right_truncation
  '22007': 400, // invalid_datetime_format
  '22008': 400, // datetime_field_overflow (p. ej. 30 de febrero)
  'P0002': 404, // no_data_found (lo lanzan nuestras funciones de app.*)
  '55000': 409, // object_not_in_prerequisite_state (p. ej. solicitud ya resuelta)
};

// Mensajes para restricciones concretas que la persona puede corregir.
const MESSAGE_BY_CONSTRAINT: Record<string, string> = {
  shift_types_name_idx: 'Ya hay un turno o una ausencia con ese nombre en el grupo',
  roster_patterns_name_idx: 'Ya hay un ciclo con ese nombre en el grupo',
  roster_one_per_kind: 'Un día solo puede tener un turno y, si el grupo lo permite, una ausencia',
  roster_one_per_kind_placeholder: 'Un día solo puede tener un turno y, si el grupo lo permite, una ausencia',
  roster_one_per_kind_group: 'Un día solo puede tener un turno y, si el grupo lo permite, una ausencia',
  group_holidays_group_id_day_key: 'Ese día ya tiene un festivo local',
};

const MESSAGE_BY_STATUS: Record<number, string> = {
  400: 'Datos no válidos',
  403: 'No tienes permiso para esta acción',
  404: 'No encontrado',
  409: 'Ya existe',
  500: 'Error interno',
};

/**
 * Convierte errores de PostgreSQL en respuestas HTTP sin filtrar detalles internos.
 * Solo se muestra el texto del error si la base de datos lo marca como
 * público (HINT = 'public', en las funciones de las migraciones).
 */
@Catch(pg.DatabaseError)
export class PgExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('PostgreSQL');

  catch(error: pg.DatabaseError, host: ArgumentsHost): void {
    const status = STATUS_BY_CODE[error.code ?? ''] ?? 500;
    if (status === 500) this.logger.error(`${error.code ?? '?'} ${error.message}`);
    const message = status === 500 ? MESSAGE_BY_STATUS[500]
      : error.hint === 'public' ? error.message
      : MESSAGE_BY_CONSTRAINT[error.constraint ?? ''] ?? MESSAGE_BY_STATUS[status];
    host.switchToHttp().getResponse<Response>().status(status).json({ statusCode: status, message });
  }
}
