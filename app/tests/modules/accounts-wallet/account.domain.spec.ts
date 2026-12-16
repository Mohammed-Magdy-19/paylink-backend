import { DomainError, ErrorCode } from '../../../src/shared';
import {
  Account,
  AccountConflictError,
} from '../../../src/modules/accounts-wallet';

function registeredAccount(): Account {
  return Account.registerCustomer({
    id: 'account-1',
    phoneNumber: '01012345678',
    name: 'Test Customer',
    createdAt: new Date('2026-12-16T10:00:00.000Z'),
  });
}

describe('Accounts domain', () => {
  it('test_register_creates_customer_at_basic_level_and_active_status', () => {
    const account = registeredAccount();

    expect(account).toMatchObject({
      id: 'account-1',
      phoneNumber: '01012345678',
      name: 'Test Customer',
      role: 'customer',
      verificationLevel: 'BASIC',
      status: 'ACTIVE',
    });
  });

  it('test_upgrade_transitions_basic_account_to_verified', () => {
    const account = registeredAccount();
    const upgraded = account.upgradeToVerified();

    expect(upgraded.verificationLevel).toBe('VERIFIED');
    expect(account.verificationLevel).toBe('BASIC');
  });

  it('test_upgrade_rejects_an_account_that_is_already_verified', () => {
    const upgraded = registeredAccount().upgradeToVerified();

    expect(() => upgraded.upgradeToVerified()).toThrow(AccountConflictError);
  });

  it('test_block_and_unblock_follow_active_blocked_transitions', () => {
    const account = registeredAccount();
    const blocked = account.block();
    const unblocked = blocked.unblock();

    expect(blocked.status).toBe('BLOCKED');
    expect(unblocked.status).toBe('ACTIVE');
  });

  it('test_blocked_account_cannot_pay', () => {
    const account = registeredAccount().block();

    expect(() => account.assertCanPay()).toThrow(
      new DomainError(
        ErrorCode.ACCOUNT_BLOCKED,
        'Payment rejected: account blocked.',
      ),
    );
  });

  it.each([
    ['block an already blocked account', () => registeredAccount().block().block()],
    ['unblock an active account', () => registeredAccount().unblock()],
  ])('test_rejects_invalid_status_transition_%s', (_description, transition) => {
    expect(transition).toThrow(AccountConflictError);
  });
});
