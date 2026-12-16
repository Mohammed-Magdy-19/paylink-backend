import type { PrismaClient } from '@prisma/client';
import {
  createTransactionContext,
  type TransactionContext,
} from './transaction-context';

export type TransactionWork<T> = (transaction: TransactionContext) => Promise<T>;

export function runInTransaction<T>(
  prisma: PrismaClient,
  work: TransactionWork<T>,
): Promise<T> {
  return prisma.$transaction((transaction) =>
    work(createTransactionContext(transaction)),
  );
}

export function withTransaction<T>(
  existingTransaction: TransactionContext | undefined,
  work: TransactionWork<T>,
  openTransaction: (work: TransactionWork<T>) => Promise<T>,
): Promise<T> {
  return existingTransaction ? work(existingTransaction) : openTransaction(work);
}
