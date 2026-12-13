import { UnprocessableEntityException, ValidationPipe } from '@nestjs/common';
import { flattenErrors } from './flatten-errors';

// The global pipe of plan section 8.4: shape checks only, unknown fields
// rejected, implicit conversion OFF, 422 with the standard error envelope.
// The shared copy of this kit belongs to task A1; the mock billers keep their
// own so they do not depend on the application modules (ADR-005).
export function createMockValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    errorHttpStatusCode: 422,
    exceptionFactory: (errors) =>
      new UnprocessableEntityException({
        statusCode: 422,
        message: 'Validation failed',
        errors: flattenErrors(errors),
      }),
  });
}
