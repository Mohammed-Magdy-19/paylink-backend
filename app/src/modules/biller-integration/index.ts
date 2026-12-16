// Public entry of the Biller Integration module (ADR-001 section 5 rule 1):
// other modules import only from here. The surface is frozen in
// docs/design/specs/module-interfaces.md; change it there first.

export { BillerIntegrationModule } from './biller-integration.module';

// Port, factory contract and injection token.
export type { BillerAdapter } from './ports/biller-adapter.port';
export type { BillerAdapterFactory } from './ports/biller-adapter-factory.port';
export { BILLER_ADAPTER_FACTORY } from './ports/biller-adapter-factory.port';

// Canonical models.
export type {
  BillerCode,
  BillerFields,
  BillerInquiryRequest,
  BillerInquiryResult,
  BillerPayOutcome,
  BillerPayRequest,
  BillerPayStatus,
  BillerStatusRequest,
  BillerStatusResult,
} from './domain/biller.model';

// Error-code taxonomy.
export { BillerError } from './domain/biller-error';
export type {
  BillerErrorContext,
  BillerOperation,
} from './domain/biller-error';
export {
  BILLER_ERROR_CODES,
  BILLER_REFUSAL_REASONS,
  isBillerErrorCode,
  isBillerRefusalReason,
} from './domain/biller-error-code';
export type {
  BillerErrorCode,
  BillerRefusalReason,
} from './domain/biller-error-code';

// Fake adapter, for tests of modules that use the port (B4a).
export { FakeBillerAdapter } from './infrastructure/fake-biller-adapter';
export type {
  FakeBill,
  FakeBillerOptions,
} from './infrastructure/fake-biller-adapter';
