import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../shared/db';
import { Account, AccountConflictError } from '../domain/account';
import type {
  AccountsRepository,
  CustomerRegistration,
  StoredAccount,
} from '../application/accounts-repository';
import type { TransactionContext } from '../../../shared/db';
import { getPrismaTransaction } from '../../../shared/db';

@Injectable()
export class PrismaAccountsRepository implements AccountsRepository {
  constructor(private readonly prisma: PrismaService) {}

  transaction<T>(
    work: (transaction: TransactionContext) => Promise<T>,
  ): Promise<T> {
    return this.prisma.runInTransaction(work);
  }

  async createCustomer(
    registration: CustomerRegistration,
    transaction: TransactionContext,
  ): Promise<StoredAccount> {
    const client = getPrismaTransaction(transaction);
    let account;
    try {
      account = await client.account.create({
        data: {
          phoneNumber: registration.phoneNumber,
          name: registration.name,
          role: 'CUSTOMER',
          verificationLevel: 'BASIC',
          status: 'ACTIVE',
        },
        select: accountSelection,
      });
    } catch (error: unknown) {
      if (isUniqueConstraintViolation(error)) {
        throw new AccountConflictError(
          'ALREADY_REGISTERED',
          'This phone number is already registered.',
        );
      }
      throw error;
    }

    const wallet = await client.wallet.create({
      data: { accountId: account.id, walletType: 'CUSTOMER' },
      select: { id: true },
    });
    return toStoredAccount({ ...account, wallets: [wallet] });
  }

  async findById(
    accountId: string,
    transaction: TransactionContext,
  ): Promise<StoredAccount | null> {
    const client = getPrismaTransaction(transaction);
    const account = await client.account.findUnique({
      where: { id: accountId },
      select: accountSelection,
    });
    return account ? toStoredAccount(account) : null;
  }

  async update(
    account: Account,
    transaction: TransactionContext,
  ): Promise<StoredAccount> {
    const client = getPrismaTransaction(transaction);
    const updated = await client.account.update({
      where: { id: account.id },
      data: {
        verificationLevel: account.verificationLevel,
        status: account.status,
      },
      select: accountSelection,
    });
    return toStoredAccount(updated);
  }
}

const accountSelection = {
  id: true,
  phoneNumber: true,
  name: true,
  role: true,
  verificationLevel: true,
  status: true,
  createdAt: true,
  wallets: {
    where: { walletType: 'CUSTOMER' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true },
  },
} satisfies Prisma.AccountSelect;

function toStoredAccount(
  row: Prisma.AccountGetPayload<{ select: typeof accountSelection }>,
): StoredAccount {
  const role = parseRole(row.role);
  const verificationLevel = parseVerificationLevel(row.verificationLevel);
  const status = parseAccountStatus(row.status);

  return {
    account: Account.reconstitute({
      id: row.id,
      phoneNumber: row.phoneNumber,
      name: row.name,
      role,
      verificationLevel,
      status,
      createdAt: row.createdAt,
    }),
    walletId: row.wallets[0]?.id ?? null,
  };
}

function parseRole(value: string): Account['role'] {
  switch (value) {
    case 'CUSTOMER':
      return 'customer';
    case 'AGENT':
      return 'agent';
    case 'ADMIN':
      return 'admin';
    case 'SUPPORT':
      return 'support';
    default:
      throw new Error(`Unsupported account role in database: ${value}`);
  }
}

function parseVerificationLevel(value: string): Account['verificationLevel'] {
  if (value === 'BASIC' || value === 'VERIFIED') {
    return value;
  }
  throw new Error(`Unsupported verification level in database: ${value}`);
}

function parseAccountStatus(value: string): Account['status'] {
  if (value === 'ACTIVE' || value === 'BLOCKED') {
    return value;
  }
  throw new Error(`Unsupported account status in database: ${value}`);
}

function isUniqueConstraintViolation(
  error: unknown,
): error is { code: 'P2002' } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2002'
  );
}
