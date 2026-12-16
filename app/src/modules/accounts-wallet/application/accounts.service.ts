import { Inject, Injectable } from '@nestjs/common';
import {
  AuditService,
  type AuditActorRole,
} from '../../../shared/db';
import {
  Account,
  AccountNotFoundError,
} from '../domain/account';
import {
  ACCOUNTS_REPOSITORY,
  type AccountsRepository,
  type StoredAccount,
} from './accounts-repository';

export interface RegisterCustomerRequest {
  readonly name: string;
  readonly phoneNumber: string;
}

export interface AccountView {
  readonly id: string;
  readonly walletId: string | null;
  readonly phoneNumber: string;
  readonly name: string;
  readonly role: Account['role'];
  readonly verificationLevel: Account['verificationLevel'];
  readonly status: Account['status'];
  readonly createdAt: string;
}

@Injectable()
export class AccountsService {
  constructor(
    @Inject(ACCOUNTS_REPOSITORY)
    private readonly repository: AccountsRepository,
    private readonly audit: AuditService,
  ) {}

  registerCustomer(request: RegisterCustomerRequest): Promise<AccountView> {
    return this.repository.transaction(async (transaction) => {
      const stored = await this.repository.createCustomer(request, transaction);
      return toAccountView(stored);
    });
  }

  upgrade(
    accountId: string,
    actorId: string,
    reason: string,
    actorRole: AuditActorRole,
  ): Promise<AccountView> {
    return this.transition(
      accountId,
      actorId,
      reason,
      'ACCOUNT_UPGRADED',
      actorRole,
      (account) => account.upgradeToVerified(),
    );
  }

  block(
    accountId: string,
    actorId: string,
    reason: string,
    actorRole: AuditActorRole,
  ): Promise<AccountView> {
    return this.transition(
      accountId,
      actorId,
      reason,
      'ACCOUNT_BLOCKED',
      actorRole,
      (account) => account.block(),
    );
  }

  unblock(
    accountId: string,
    actorId: string,
    reason: string,
    actorRole: AuditActorRole,
  ): Promise<AccountView> {
    return this.transition(
      accountId,
      actorId,
      reason,
      'ACCOUNT_UNBLOCKED',
      actorRole,
      (account) => account.unblock(),
    );
  }

  assertCanPay(accountId: string): Promise<void> {
    return this.repository.transaction(async (transaction) => {
      const stored = await this.repository.findById(accountId, transaction);
      if (!stored) {
        throw new AccountNotFoundError(accountId);
      }
      stored.account.assertCanPay();
    });
  }

  private transition(
    accountId: string,
    actorId: string,
    reason: string,
    action: string,
    actorRole: AuditActorRole,
    change: (account: Account) => Account,
  ): Promise<AccountView> {
    return this.repository.transaction(async (transaction) => {
      const stored = await this.repository.findById(accountId, transaction);
      if (!stored) {
        throw new AccountNotFoundError(accountId);
      }

      const updated = await this.repository.update(
        change(stored.account),
        transaction,
      );
      await this.audit.append(
        {
          actorId,
          actorRole,
          action,
          entityType: 'account',
          entityId: accountId,
          reason,
          relatedReference: accountId,
          beforeValue:
            action === 'ACCOUNT_UPGRADED'
              ? stored.account.verificationLevel
              : stored.account.status,
          afterValue:
            action === 'ACCOUNT_UPGRADED'
              ? updated.account.verificationLevel
              : updated.account.status,
        },
        transaction,
      );

      return toAccountView(updated);
    });
  }
}

function toAccountView(stored: StoredAccount): AccountView {
  const { account } = stored;
  return {
    id: account.id,
    walletId: stored.walletId,
    phoneNumber: account.phoneNumber,
    name: account.name,
    role: account.role,
    verificationLevel: account.verificationLevel,
    status: account.status,
    createdAt: account.createdAt.toISOString(),
  };
}
