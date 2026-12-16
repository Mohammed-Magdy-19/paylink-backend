import {
  BillerCode,
  BillerInquiryRequest,
  BillerInquiryResult,
  BillerPayOutcome,
  BillerPayRequest,
  BillerStatusRequest,
  BillerStatusResult,
} from '../domain/biller.model';

// The port every biller adapter implements. Each adapter translates the
// canonical model to one biller's protocol and back (Adapter + ACL, plan
// section 6.1). Exactly four methods: the contract is frozen in
// module-interfaces.md.
export interface BillerAdapter {
  readonly billerCode: BillerCode;

  // Live bill lookup. Throws BillerError: BILL_NOT_FOUND,
  // NO_LIVE_INQUIRY (the biller has no inquiry) or BILLER_UNAVAILABLE.
  inquiry(request: BillerInquiryRequest): Promise<BillerInquiryResult>;

  // Submits a payment. Never throws for a biller result; see BillerPayOutcome.
  pay(request: BillerPayRequest): Promise<BillerPayOutcome>;

  // Asks the biller what happened to a payment. Throws BillerError:
  // BILLER_UNAVAILABLE when the biller cannot be reached.
  queryStatus(request: BillerStatusRequest): Promise<BillerStatusResult>;

  // A cheap health check used before a payment is created. Never throws:
  // false means unavailable.
  isAvailable(): Promise<boolean>;
}
