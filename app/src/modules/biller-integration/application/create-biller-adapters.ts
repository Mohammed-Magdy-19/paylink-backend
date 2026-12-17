import { BillerAdapter } from '../ports/biller-adapter.port';
import { BillerIntegrationConfig } from './biller-integration-config';

// Builds the real adapter of every enabled biller, each with its own HTTP
// client and agent, wrapped in its own breaker, bulkhead and retry.
export function createBillerAdapters(config: BillerIntegrationConfig): BillerAdapter[] {
  throw new Error(`not implemented: ${config.billers.length}`);
}
