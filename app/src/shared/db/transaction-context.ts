import type { Prisma } from '@prisma/client';

const transactionContextBrand: unique symbol = Symbol('TransactionContext');
const prismaTransactions = new WeakMap<TransactionContext, Prisma.TransactionClient>();

export interface TransactionContext {
  readonly [transactionContextBrand]: true;
}

export function createTransactionContext(
  transaction: Prisma.TransactionClient,
): TransactionContext {
  const context = Object.freeze({ [transactionContextBrand]: true as const });
  prismaTransactions.set(context, transaction);
  return context;
}

export function getPrismaTransaction(
  context: TransactionContext,
): Prisma.TransactionClient {
  const transaction = prismaTransactions.get(context);
  if (!transaction) {
    throw new Error('TransactionContext was not created by this database layer');
  }
  return transaction;
}
