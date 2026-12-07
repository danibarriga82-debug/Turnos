import { BadRequestException, type PipeTransform } from '@nestjs/common';
import { z } from 'zod';

/** Valida el cuerpo de una petición con un esquema de Zod. */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: z.ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException(result.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`));
    }
    return result.data;
  }
}

/** Nombre de organización o grupo: mismas reglas que el CHECK de la base de datos (1 a 120 caracteres). */
export const NameInput = z.object({ name: z.string().trim().min(1).max(120) });
export type NameInput = z.infer<typeof NameInput>;
