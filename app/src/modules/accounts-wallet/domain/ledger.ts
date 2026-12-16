import { Money } from '../../../shared';

export type LedgerAccount =
  | 'CUSTOMER_AVAILABLE'
  | 'CUSTOMER_HELD'
  | 'BILLER_PAYABLE'
  | 'PAYLINK_FEE_INCOME'
  | 'AGENT_WALLET'
  | 'COMMISSION_EXPENSE';

export type LedgerDirection = 'DEBIT' | 'CREDIT';

export interface LedgerPosting {
  walletId: string;
  ledgerAccount: LedgerAccount;
  direction: LedgerDirection;
  amount: Money;
  actorId: string;
  reason: string;
  paymentId: string | null;
}

export interface LedgerRecord extends LedgerPosting {
  id: string;
  createdAt: string;
}

export interface WalletBalances {
  available: Money;
  held: Money;
}

export interface TopUpInput {
  customerWalletId: string;
  fundingWalletId: string;
  amount: string;
  method: 'card' | 'agent_cash';
  actorId: string;
}

export interface HoldInput {
  customerWalletId: string;
  amount: string;
  available: Money;
  actorId: string;
  paymentId: string;
}

export interface ChargeInput {
  customerWalletId: string;
  billerPayableWalletId: string;
  systemWalletId: string;
  agentWalletId?: string;
  totalAmount: string;
  billAmount: string;
  feeAmount: string;
  commissionAmount?: string;
  actorId: string;
  paymentId: string;
}

export interface ReleaseInput {
  customerWalletId: string;
  amount: string;
  actorId: string;
  paymentId: string;
}

export function topUp(input: TopUpInput): LedgerPosting[] {
  throw new Error('not implemented');
}

export function hold(input: HoldInput): LedgerPosting[] {
  throw new Error('not implemented');
}

export function charge(input: ChargeInput): LedgerPosting[] {
  throw new Error('not implemented');
}

export function release(input: ReleaseInput): LedgerPosting[] {
  throw new Error('not implemented');
}

export function deriveBalances(
  entries: LedgerPosting[],
  walletId: string,
): WalletBalances {
  throw new Error('not implemented');
}
