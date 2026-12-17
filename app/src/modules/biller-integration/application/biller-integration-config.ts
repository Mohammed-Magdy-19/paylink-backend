import { BillerResilienceConfig } from '../resilience/resilient-biller-adapter';

// The billers PayLink has a real adapter for.
export const KNOWN_BILLER_CODES = ['ELECTROCO', 'AQUACO', 'TOPUPNET'] as const;
export type KnownBillerCode = (typeof KNOWN_BILLER_CODES)[number];

export interface BillerConnectionConfig extends BillerResilienceConfig {
  readonly code: KnownBillerCode;
  readonly baseUrl: string;
  // The longest the biller may take to answer one HTTP request.
  readonly timeoutMs: number;
  // Where TopUpNet reports its result later; null for the other billers.
  readonly callbackUrl: string | null;
}

export interface BillerIntegrationConfig {
  readonly billers: readonly BillerConnectionConfig[];
}

// Reads the biller settings from the environment (Q46). Nothing has a default
// in code: a missing or invalid value stops the start-up and names the variable.
export function loadBillerIntegrationConfig(env: NodeJS.ProcessEnv): BillerIntegrationConfig {
  throw new Error(`not implemented: ${Object.keys(env).length}`);
}
