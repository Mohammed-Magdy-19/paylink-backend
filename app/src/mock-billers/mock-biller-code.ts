// The three mock billers. The value is also the MOCK_BILLER environment value
// that selects which biller a container runs (ADR-005).
export const MOCK_BILLER_CODES = ['electroco', 'aquaco', 'topupnet'] as const;

export type MockBillerCode = (typeof MOCK_BILLER_CODES)[number];

export function isMockBillerCode(value: unknown): value is MockBillerCode {
  return (
    typeof value === 'string' &&
    (MOCK_BILLER_CODES as readonly string[]).includes(value)
  );
}
