import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Pool } from 'pg';
import {
  runInTransaction as executeInTransaction,
  withTransaction as joinTransaction,
  type TransactionWork,
} from './transaction';
import type { TransactionContext } from './transaction-context';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly pool: Pool;
  private closing = false;

  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL must be set before PrismaService is created');
    }

    const pool = new Pool({ connectionString });
    super({
      adapter: new PrismaPg(pool, { disposeExternalPool: false }),
    });
    this.pool = pool;
    this.pool.on('error', (error: Error) => {
      if (!this.closing) {
        throw error;
      }
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    this.closing = true;
    try {
      await this.$disconnect();
    } finally {
      await this.pool.end();
    }
  }

  runInTransaction<T>(work: TransactionWork<T>): Promise<T> {
    return executeInTransaction(this, work);
  }

  withTransaction<T>(
    existingTransaction: TransactionContext | undefined,
    work: TransactionWork<T>,
  ): Promise<T> {
    return joinTransaction(existingTransaction, work, (run) =>
      this.runInTransaction(run),
    );
  }
}
