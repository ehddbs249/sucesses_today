import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { ZodTypeAny, output } from 'zod';

/** packages/shared의 zod 스키마로 요청을 검증해 FE/BE가 같은 규칙을 쓰게 한다. */
export class ZodValidationPipe<T extends ZodTypeAny> implements PipeTransform<unknown, output<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): output<T> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        errors: result.error.flatten(),
      });
    }
    return result.data;
  }
}
