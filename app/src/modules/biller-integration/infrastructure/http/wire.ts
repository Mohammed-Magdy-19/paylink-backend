// Small readers for biller replies. A reply is untrusted input: every field is
// checked before it is used, and a reply that does not fit is treated as
// unreadable by the adapter, never guessed at.

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readString(source: unknown, key: string): string | null {
  if (!isRecord(source)) {
    return null;
  }
  const value = source[key];
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}
