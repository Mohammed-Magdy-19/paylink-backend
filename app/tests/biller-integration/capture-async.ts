import { TestOutcome } from '../shared/test-outcome';

// Async twin of capture() in tests/shared/test-outcome.ts, with the same
// 'not implemented' convention for red-stage stubs.
export async function captureAsync<T>(
  operation: () => Promise<T>,
): Promise<TestOutcome<T>> {
  try {
    return { kind: 'value', value: await operation() };
  } catch (error) {
    if (error instanceof Error && error.message === 'not implemented') {
      return { kind: 'not-implemented' };
    }

    return { kind: 'error', error };
  }
}
