import {
  customerMessageFor,
  DomainError,
  ErrorCode,
} from '../../../shared';

export type AccountRole = 'customer' | 'agent' | 'admin' | 'support';
export type VerificationLevel = 'BASIC' | 'VERIFIED';
export type AccountStatus = 'ACTIVE' | 'BLOCKED';
export type AccountErrorCode = 'ALREADY_REGISTERED' | 'ACCOUNT_CONFLICT';

export interface AccountProperties {
  readonly id: string;
  readonly phoneNumber: string;
  readonly name: string;
  readonly role: AccountRole;
  readonly verificationLevel: VerificationLevel;
  readonly status: AccountStatus;
  readonly createdAt: Date;
}

export interface NewCustomerProperties {
  readonly id: string;
  readonly phoneNumber: string;
  readonly name: string;
  readonly createdAt: Date;
}

export class AccountConflictError extends Error {
  constructor(
    readonly code: AccountErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AccountConflictError';
  }
}

export class AccountNotFoundError extends Error {
  constructor(accountId: string) {
    super(`Account ${accountId} was not found`);
    this.name = 'AccountNotFoundError';
  }
}

export class Account {
  private constructor(
    readonly id: string,
    readonly phoneNumber: string,
    readonly name: string,
    readonly role: AccountRole,
    readonly verificationLevel: VerificationLevel,
    readonly status: AccountStatus,
    readonly createdAt: Date,
  ) {}

  static registerCustomer(properties: NewCustomerProperties): Account {
    return new Account(
      properties.id,
      properties.phoneNumber,
      properties.name,
      'customer',
      'BASIC',
      'ACTIVE',
      properties.createdAt,
    );
  }

  static reconstitute(properties: AccountProperties): Account {
    return new Account(
      properties.id,
      properties.phoneNumber,
      properties.name,
      properties.role,
      properties.verificationLevel,
      properties.status,
      properties.createdAt,
    );
  }

  upgradeToVerified(): Account {
    if (this.role !== 'customer' || this.verificationLevel !== 'BASIC') {
      throw new AccountConflictError(
        'ACCOUNT_CONFLICT',
        'Only a basic customer account can be upgraded.',
      );
    }

    return this.copy({ verificationLevel: 'VERIFIED' });
  }

  block(): Account {
    if (this.status !== 'ACTIVE') {
      throw new AccountConflictError(
        'ACCOUNT_CONFLICT',
        'Only an active account can be blocked.',
      );
    }
    return this.copy({ status: 'BLOCKED' });
  }

  unblock(): Account {
    if (this.status !== 'BLOCKED') {
      throw new AccountConflictError(
        'ACCOUNT_CONFLICT',
        'Only a blocked account can be unblocked.',
      );
    }
    return this.copy({ status: 'ACTIVE' });
  }

  assertCanPay(): void {
    if (this.status === 'BLOCKED') {
      throw new DomainError(
        ErrorCode.ACCOUNT_BLOCKED,
        customerMessageFor(ErrorCode.ACCOUNT_BLOCKED),
      );
    }
  }

  private copy(
    changes: Partial<
      Pick<AccountProperties, 'verificationLevel' | 'status'>
    >,
  ): Account {
    return new Account(
      this.id,
      this.phoneNumber,
      this.name,
      this.role,
      changes.verificationLevel ?? this.verificationLevel,
      changes.status ?? this.status,
      this.createdAt,
    );
  }
}
