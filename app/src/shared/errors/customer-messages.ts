import { ErrorCode } from './error-code';

export function customerMessageFor(
  _code: ErrorCode,
  _parameters: Readonly<Record<string, string>> = {},
): string {
  throw new Error('not implemented');
}
