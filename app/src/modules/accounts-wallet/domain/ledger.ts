import { DomainError, ErrorCode, Money } from '../../../shared';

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
  availableFunding?: Money;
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
  heldBalance: Money;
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
  heldBalance: Money;
  actorId: string;
  paymentId: string;
}

export interface RefundCompletedInput {
  customerWalletId: string;
  billerPayableWalletId: string;
  systemWalletId: string;
  billAmount: string;
  feeAmount: string;
  actorId: string;
  paymentId: string;
  reason?: string;
}

export function topUp(input: TopUpInput): LedgerPosting[] {
  const amount = positiveAmount(input.amount);
  if (
    input.method === 'agent_cash' &&
    (!input.availableFunding || input.availableFunding.lessThan(amount))
  ) {
    throw new DomainError(ErrorCode.INSUFFICIENT_FUNDS, 'Agent wallet has insufficient funds');
  }

  const fundingAccount: LedgerAccount =
    input.method === 'card' ? 'CUSTOMER_AVAILABLE' : 'AGENT_WALLET';
  const postings: LedgerPosting[] = [
    {
      walletId: input.fundingWalletId,
      ledgerAccount: fundingAccount,
      direction: 'DEBIT',
      amount,
      actorId: input.actorId,
      reason:
        input.method === 'card'
          ? 'Card top-up funding source'
          : 'Agent cash top-up',
      paymentId: null,
    },
    {
      walletId: input.customerWalletId,
      ledgerAccount: 'CUSTOMER_AVAILABLE',
      direction: 'CREDIT',
      amount,
      actorId: input.actorId,
      reason: 'Wallet top-up',
      paymentId: null,
    },
  ];

  assertBalanced(postings);
  return postings;
}

export function hold(input: HoldInput): LedgerPosting[] {
  const amount = positiveAmount(input.amount);
  if (input.available.lessThan(amount)) {
    throw new DomainError(
      ErrorCode.INSUFFICIENT_FUNDS,
      'Payment rejected: insufficient wallet balance.',
    );
  }

  const postings: LedgerPosting[] = [
    posting(input.customerWalletId, 'CUSTOMER_AVAILABLE', 'DEBIT', amount, input.actorId, 'Hold funds', input.paymentId),
    posting(input.customerWalletId, 'CUSTOMER_HELD', 'CREDIT', amount, input.actorId, 'Hold funds', input.paymentId),
  ];
  assertBalanced(postings);
  return postings;
}

export function charge(input: ChargeInput): LedgerPosting[] {
  const total = positiveAmount(input.totalAmount);
  const bill = positiveAmount(input.billAmount);
  const fee = nonNegativeAmount(input.feeAmount);
  const commission = nonNegativeAmount(input.commissionAmount ?? '0.00');
  if (!bill.add(fee).equals(total)) {
    throw invalidAmount();
  }
  if (input.heldBalance.lessThan(total)) {
    throw new DomainError(
      ErrorCode.INSUFFICIENT_FUNDS,
      'Payment has insufficient held funds',
    );
  }
  if (!input.agentWalletId && !commission.isZero()) {
    throw invalidAmount();
  }

  const postings: LedgerPosting[] = [
    posting(input.customerWalletId, 'CUSTOMER_HELD', 'DEBIT', total, input.actorId, 'Complete payment', input.paymentId),
    posting(input.billerPayableWalletId, 'BILLER_PAYABLE', 'CREDIT', bill, input.actorId, 'Biller payable', input.paymentId),
  ];
  if (!fee.isZero()) {
    postings.push(
      posting(input.systemWalletId, 'PAYLINK_FEE_INCOME', 'CREDIT', fee, input.actorId, 'Payment fee income', input.paymentId),
    );
  }
  if (input.agentWalletId && !commission.isZero()) {
    postings.push(
      posting(input.systemWalletId, 'COMMISSION_EXPENSE', 'DEBIT', commission, input.actorId, 'Agent commission expense', input.paymentId),
      posting(input.agentWalletId, 'AGENT_WALLET', 'CREDIT', commission, input.actorId, 'Agent commission', input.paymentId),
    );
  }
  assertBalanced(postings);
  return postings;
}

export function release(input: ReleaseInput): LedgerPosting[] {
  const amount = positiveAmount(input.amount);
  if (input.heldBalance.lessThan(amount)) {
    throw new DomainError(
      ErrorCode.INSUFFICIENT_FUNDS,
      'Wallet has insufficient held funds to release',
    );
  }
  const postings: LedgerPosting[] = [
    posting(input.customerWalletId, 'CUSTOMER_HELD', 'DEBIT', amount, input.actorId, 'Release held funds', input.paymentId),
    posting(input.customerWalletId, 'CUSTOMER_AVAILABLE', 'CREDIT', amount, input.actorId, 'Release held funds', input.paymentId),
  ];
  assertBalanced(postings);
  return postings;
}

export function refundCompleted(input: RefundCompletedInput): LedgerPosting[] {
  const bill = positiveAmount(input.billAmount);
  const fee = nonNegativeAmount(input.feeAmount);
  const total = bill.add(fee);
  const reason = input.reason ?? 'Refund for completed payment';

  const postings: LedgerPosting[] = [
    posting(
      input.billerPayableWalletId,
      'BILLER_PAYABLE',
      'DEBIT',
      bill,
      input.actorId,
      reason,
      input.paymentId,
    ),
  ];

  if (!fee.isZero()) {
    postings.push(
      posting(
        input.systemWalletId,
        'PAYLINK_FEE_INCOME',
        'DEBIT',
        fee,
        input.actorId,
        reason,
        input.paymentId,
      ),
    );
  }

  postings.push(
    posting(
      input.customerWalletId,
      'CUSTOMER_AVAILABLE',
      'CREDIT',
      total,
      input.actorId,
      reason,
      input.paymentId,
    ),
  );

  assertBalanced(postings);
  return postings;
}

export function deriveBalances(
  entries: LedgerPosting[],
  walletId: string,
): WalletBalances {
  return entries.reduce<WalletBalances>(
    (balances, entry) => {
      if (entry.walletId !== walletId) {
        return balances;
      }

      const signedAmount =
        entry.direction === 'CREDIT' ? entry.amount : entry.amount.negate();
      if (
        entry.ledgerAccount === 'CUSTOMER_AVAILABLE' ||
        entry.ledgerAccount === 'AGENT_WALLET'
      ) {
        balances.available = balances.available.add(signedAmount);
      } else if (entry.ledgerAccount === 'CUSTOMER_HELD') {
        balances.held = balances.held.add(signedAmount);
      }
      return balances;
    },
    { available: Money.zero(), held: Money.zero() },
  );
}

function posting(
  walletId: string,
  ledgerAccount: LedgerAccount,
  direction: LedgerDirection,
  amount: Money,
  actorId: string,
  reason: string,
  paymentId: string,
): LedgerPosting {
  return { walletId, ledgerAccount, direction, amount, actorId, reason, paymentId };
}

function positiveAmount(value: string): Money {
  const amount = parseAmount(value);
  if (amount.isZero()) {
    throw invalidAmount();
  }
  return amount;
}

function nonNegativeAmount(value: string): Money {
  return parseAmount(value);
}

function parseAmount(value: string): Money {
  try {
    return Money.fromString(value);
  } catch (error) {
    if (error instanceof TypeError) {
      throw invalidAmount();
    }
    throw error;
  }
}

function invalidAmount(): DomainError {
  return new DomainError(
    ErrorCode.INVALID_AMOUNT,
    'Please enter a valid amount greater than 0.00 EGP.',
  );
}

function assertBalanced(postings: LedgerPosting[]): void {
  const total = postings.reduce(
    (sum, entry) =>
      entry.direction === 'CREDIT'
        ? sum.add(entry.amount)
        : sum.subtract(entry.amount),
    Money.zero(),
  );
  if (!total.isZero()) {
    throw new Error(`Ledger postings are not balanced: ${total.toString()}`);
  }
}
