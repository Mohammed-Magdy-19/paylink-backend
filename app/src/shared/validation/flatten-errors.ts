import { ValidationError } from 'class-validator';

export function flattenErrors(
  _errors: ValidationError[],
  _parent = '',
): Record<string, string[]> {
  throw new Error('not implemented');
}
