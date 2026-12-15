import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsString, Matches } from 'class-validator';

const MONEY_PATTERN = /^\d{1,10}(?:\.\d{1,2})?$/;
const EGYPTIAN_PHONE_PATTERN = /^01[0-9]{9}$/;

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export function MoneyString(): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }) => trimString(value)),
    IsString({ message: 'must be a decimal string' }),
    Matches(MONEY_PATTERN, {
      message: 'must be a non-negative EGP decimal with at most 2 decimals',
    }),
  );
}

export function Trim(): PropertyDecorator {
  return Transform(({ value }) => trimString(value));
}

export function IsEgyptianPhone(): PropertyDecorator {
  return applyDecorators(
    IsString({ message: 'must be a string' }),
    Matches(EGYPTIAN_PHONE_PATTERN, {
      message: 'must be an Egyptian phone number',
    }),
  );
}
