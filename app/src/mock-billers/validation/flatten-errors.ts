import { ValidationError } from '@nestjs/common';

// Turns class-validator errors into { "field.path": ["message"] }, including
// nested objects (a flat reduce would lose them).
export function flattenErrors(
  errors: ValidationError[],
  parent = '',
): Record<string, string[]> {
  return errors.reduce<Record<string, string[]>>((acc, error) => {
    const path = parent ? `${parent}.${error.property}` : error.property;
    if (error.constraints) {
      acc[path] = Object.values(error.constraints);
    }
    if (error.children?.length) {
      Object.assign(acc, flattenErrors(error.children, path));
    }
    return acc;
  }, {});
}
