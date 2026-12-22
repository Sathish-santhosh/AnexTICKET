import { HttpStatus, PipeTransform } from '@nestjs/common';
import { ZodType, ZodTypeDef } from 'zod';
import { AppException } from '../exceptions/app-exception';

export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  // Input is `unknown`: schemas may transform (e.g. "true" query strings into booleans)
  constructor(private readonly schema: ZodType<T, ZodTypeDef, unknown>) {}

  transform(value: unknown): T {
    const parsed = this.schema.safeParse(value);
    if (!parsed.success) {
      throw new AppException(
        'VALIDATION_ERROR',
        'Request validation failed',
        HttpStatus.UNPROCESSABLE_ENTITY,
        parsed.error.issues.map((issue) => ({
          field: issue.path.join('.') || undefined,
          message: issue.message,
        })),
      );
    }
    return parsed.data;
  }
}
