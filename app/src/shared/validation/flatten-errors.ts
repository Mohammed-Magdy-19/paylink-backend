import { ValidationError } from 'class-validator';

export function flattenErrors(
  errors: ValidationError[],
  parent = '',
): Record<string, string[]> {
  const flattened: Record<string, string[]> = {};

  for (const error of errors) {
    const path = parent ? `${parent}.${error.property}` : error.property;

    if (error.constraints) {
      flattened[path] = Object.values(error.constraints);
    }

    if (error.children?.length) {
      Object.assign(flattened, flattenErrors(error.children, path));
    }
  }

  return flattened;
}
