import { Type } from '@nestjs/common';

export async function expectValid<T extends object>(
  _Dto: Type<T>,
  _plain: unknown,
): Promise<T> {
  throw new Error('not implemented');
}

export async function expectInvalid<T extends object>(
  _Dto: Type<T>,
  _plain: unknown,
  _field: string,
): Promise<Record<string, string[]>> {
  throw new Error('not implemented');
}
