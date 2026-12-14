export type TestOutcome<T> =
  | { kind: 'value'; value: T }
  | { kind: 'error'; error: unknown }
  | { kind: 'not-implemented' };

export function capture<T>(operation: () => T): TestOutcome<T> {
  try {
    return { kind: 'value', value: operation() };
  } catch (error) {
    if (error instanceof Error && error.message === 'not implemented') {
      return { kind: 'not-implemented' };
    }

    return { kind: 'error', error };
  }
}
