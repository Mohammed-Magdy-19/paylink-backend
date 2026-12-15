import { Type, UnprocessableEntityException } from '@nestjs/common';
import { createValidationPipe } from './validation.config';

export async function expectValid<T extends object>(
  Dto: Type<T>,
  plain: unknown,
): Promise<T> {
  const transformed = await createValidationPipe().transform(plain, {
    type: 'body',
    metatype: Dto,
  });

  if (!(transformed instanceof Dto)) {
    throw new Error('ValidationPipe did not transform the value to the DTO');
  }

  return transformed;
}

export async function expectInvalid<T extends object>(
  Dto: Type<T>,
  plain: unknown,
  field: string,
): Promise<Record<string, string[]>> {
  try {
    await createValidationPipe().transform(plain, {
      type: 'body',
      metatype: Dto,
    });
  } catch (error) {
    if (!(error instanceof UnprocessableEntityException)) {
      throw error;
    }

    const response = error.getResponse();
    if (
      typeof response !== 'object' ||
      response === null ||
      !('errors' in response) ||
      !isErrorMap(response.errors)
    ) {
      throw new Error('Validation failure did not contain a field error map');
    }

    if (!Object.prototype.hasOwnProperty.call(response.errors, field)) {
      throw new Error(`Expected a validation error for "${field}"`);
    }

    return response.errors;
  }

  throw new Error(`Expected "${field}" to fail validation`);
}

function isErrorMap(value: unknown): value is Record<string, string[]> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (messages) =>
        Array.isArray(messages) &&
        messages.every((message) => typeof message === 'string'),
    )
  );
}
