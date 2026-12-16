import { DomainError, Money } from '../../../src/shared';
import {
  charge,
  deriveBalances,
  hold,
  release,
  topUp,
  type LedgerPosting,
} from '../../../src/modules/accounts-wallet';

function sum(postings: LedgerPosting[]): Money {
  return postings.reduce(
    (total, posting) =>
      posting.direction === 'CREDIT'
        ? total.add(posting.amount)
        : total.subtract(posting.amount),
    Money.zero(),
  );
}

function expectDomainError(operation: () => unknown, code: string): void {
  try {
    operation();
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    if (error instanceof DomainError) {
      expect(error.code).toBe(code);
    }
    return;
  }
  throw new Error(`Expected DomainError ${code}`);
}

function postingSummary(postings: LedgerPosting[]): Array<{
  walletId: string;
  ledgerAccount: string;
  direction: string;
  amount: string;
}> {
  return postings.map((posting) => ({
    walletId: posting.walletId,
    ledgerAccount: posting.ledgerAccount,
    direction: posting.direction,
    amount: posting.amount.toString(),
  }));
}

describe('Accounts and Wallet ledger domain', () => {
  it('test_ledger_entries_per_transition', () => {
    const topUpPostings = topUp({
      customerWalletId: 'customer-wallet',
      fundingWalletId: 'funding-wallet',
      amount: '500.00',
      method: 'card',
      actorId: 'customer',
    });
    const holdPostings = hold({
      customerWalletId: 'customer-wallet',
      amount: '352.50',
      available: Money.fromString('500.00'),
      actorId: 'customer',
      paymentId: 'payment',
    });
    const directCharge = charge({
      customerWalletId: 'customer-wallet',
      billerPayableWalletId: 'biller-wallet',
      systemWalletId: 'system-wallet',
      totalAmount: '352.50',
      billAmount: '350.00',
      feeAmount: '2.50',
      actorId: 'customer',
      paymentId: 'payment',
    });
    const agentCharge = charge({
      customerWalletId: 'customer-wallet',
      billerPayableWalletId: 'biller-wallet',
      systemWalletId: 'system-wallet',
      agentWalletId: 'agent-wallet',
      totalAmount: '352.50',
      billAmount: '350.00',
      feeAmount: '2.50',
      commissionAmount: '1.00',
      actorId: 'agent',
      paymentId: 'payment',
    });
    const refundPostings = release({
      customerWalletId: 'customer-wallet',
      amount: '352.50',
      actorId: 'customer',
      paymentId: 'payment',
    });

    expect(postingSummary(holdPostings)).toEqual([
      { walletId: 'customer-wallet', ledgerAccount: 'CUSTOMER_AVAILABLE', direction: 'DEBIT', amount: '352.50' },
      { walletId: 'customer-wallet', ledgerAccount: 'CUSTOMER_HELD', direction: 'CREDIT', amount: '352.50' },
    ]);
    expect(postingSummary(directCharge)).toEqual([
      { walletId: 'customer-wallet', ledgerAccount: 'CUSTOMER_HELD', direction: 'DEBIT', amount: '352.50' },
      { walletId: 'biller-wallet', ledgerAccount: 'BILLER_PAYABLE', direction: 'CREDIT', amount: '350.00' },
      { walletId: 'system-wallet', ledgerAccount: 'PAYLINK_FEE_INCOME', direction: 'CREDIT', amount: '2.50' },
    ]);
    expect(postingSummary(agentCharge)).toEqual([
      { walletId: 'customer-wallet', ledgerAccount: 'CUSTOMER_HELD', direction: 'DEBIT', amount: '352.50' },
      { walletId: 'biller-wallet', ledgerAccount: 'BILLER_PAYABLE', direction: 'CREDIT', amount: '350.00' },
      { walletId: 'system-wallet', ledgerAccount: 'PAYLINK_FEE_INCOME', direction: 'CREDIT', amount: '2.50' },
      { walletId: 'system-wallet', ledgerAccount: 'COMMISSION_EXPENSE', direction: 'DEBIT', amount: '1.00' },
      { walletId: 'agent-wallet', ledgerAccount: 'AGENT_WALLET', direction: 'CREDIT', amount: '1.00' },
    ]);
    expect(postingSummary(refundPostings)).toEqual([
      { walletId: 'customer-wallet', ledgerAccount: 'CUSTOMER_HELD', direction: 'DEBIT', amount: '352.50' },
      { walletId: 'customer-wallet', ledgerAccount: 'CUSTOMER_AVAILABLE', direction: 'CREDIT', amount: '352.50' },
    ]);
    expect(refundPostings.some((posting) =>
      ['PAYLINK_FEE_INCOME', 'COMMISSION_EXPENSE', 'AGENT_WALLET'].includes(posting.ledgerAccount),
    )).toBe(false);
    [topUpPostings, holdPostings, directCharge, agentCharge, refundPostings].forEach(
      (postings) => expect(sum(postings).toString()).toBe('0.00'),
    );
  });

  it('test_agent_cash_topup_debits_agent_and_credits_customer', () => {
    const postings = topUp({
      customerWalletId: 'customer-wallet',
      fundingWalletId: 'agent-wallet',
      amount: '25.00',
      method: 'agent_cash',
      actorId: 'agent',
    });

    expect(postingSummary(postings)).toEqual([
      { walletId: 'agent-wallet', ledgerAccount: 'AGENT_WALLET', direction: 'DEBIT', amount: '25.00' },
      { walletId: 'customer-wallet', ledgerAccount: 'CUSTOMER_AVAILABLE', direction: 'CREDIT', amount: '25.00' },
    ]);
    expect(sum(postings).toString()).toBe('0.00');
  });

  it('test_hold_rejects_insufficient_funds', () => {
    expectDomainError(() =>
      hold({
        customerWalletId: 'customer-wallet',
        amount: '352.50',
        available: Money.fromString('352.49'),
        actorId: 'customer',
        paymentId: 'payment',
      }),
    'INSUFFICIENT_FUNDS');
  });

  it.each(['0.00', '-1.00', '350.555', 'not-money'])(
    'test_invalid_amount_rejected_for_%s',
    (amount) => {
      expectDomainError(() =>
        topUp({
          customerWalletId: 'customer-wallet',
          fundingWalletId: 'funding-wallet',
          amount,
          method: 'card',
          actorId: 'customer',
        }),
      'INVALID_AMOUNT');
    },
  );

  it('test_balance_equals_sum_of_ledger', () => {
    const credit = topUp({
      customerWalletId: 'customer-wallet',
      fundingWalletId: 'funding-wallet',
      amount: '500.00',
      method: 'card',
      actorId: 'customer',
    });
    const held = hold({
      customerWalletId: 'customer-wallet',
      amount: '352.50',
      available: Money.fromString('500.00'),
      actorId: 'customer',
      paymentId: 'payment',
    });
    const returned = release({
      customerWalletId: 'customer-wallet',
      amount: '352.50',
      actorId: 'customer',
      paymentId: 'payment',
    });
    const balances = deriveBalances([...credit, ...held, ...returned], 'customer-wallet');

    expect(balances).toEqual({ available: Money.fromString('500.00'), held: Money.zero() });
  });

  it('test_exact_money_addition_0_1_plus_0_2', () => {
    expect(Money.fromString('0.10').add(Money.fromString('0.20')).toString()).toBe('0.30');
  });

  it('rejects a zero hold amount as invalid', () => {
    expectDomainError(() =>
      hold({
        customerWalletId: 'customer-wallet',
        amount: '0.00',
        available: Money.zero(),
        actorId: 'customer',
        paymentId: 'payment',
      }),
    'INVALID_AMOUNT');
  });
});
