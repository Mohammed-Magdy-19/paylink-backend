import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsString, Matches } from 'class-validator';

// Money crosses the API as a string such as "350.50" (domain rule 12). Shape
// only: up to two decimals, no sign, no exponent. Business limits are not
// checked here. Surrounding whitespace is trimmed before validation.
export function MoneyString(): PropertyDecorator {
  return applyDecorators(
    IsString({ message: 'amount must be a string like "350.50"' }),
    Matches(/^\d{1,10}(\.\d{1,2})?$/, {
      message: 'amount must be a positive decimal with at most 2 decimals',
    }),
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim() : value,
    ),
  );
}
