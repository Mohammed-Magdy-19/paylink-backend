import { ValidationPipe } from '@nestjs/common';

export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    errorHttpStatusCode: 422,
    exceptionFactory: () => {
      throw new Error('not implemented');
    },
  });
}
