import { Inject, Injectable } from '@nestjs/common';
import type {
  ChargeInput,
  HoldInput,
  LedgerRecord,
  ReleaseInput,
  WalletBalances,
} from '../domain/ledger';
import {
  charge as createCharge,
  deriveBalances,
  hold as createHold,
  release as createRelease,
  topUp as createTopUp,
} from '../domain/ledger';
import { Money } from '../../../shared';
import { withTransaction } from '../../../shared/db';
import {
  WALLET_REPOSITORY,
  type WalletRepository,
  type WalletTransaction,
} from './wallet-repository';

export interface TopUpRequest {
  amount: string;
  method: 'card' | 'agent_cash';
  actorId: string;
  agentAccountId?: string;
}

export type HoldRequest = Omit<HoldInput, 'available'>;
export type ChargeRequest = Omit<ChargeInput, 'heldBalance'>;
export type ReleaseRequest = Omit<ReleaseInput, 'heldBalance'>;

export type WalletHistoryEntry = LedgerRecord;

@Injectable()
export class WalletService {
  constructor(
    @Inject(WALLET_REPOSITORY) private readonly repository: WalletRepository,
  ) {}

  topUp(
    accountId: string,
    request: TopUpRequest,
    transaction?: WalletTransaction,
  ): Promise<WalletBalances> {
    return this.withTransaction(transaction, async (manager) => {
      const customer = await this.repository.findWalletByAccount(accountId, manager);
      if (customer.walletType !== 'CUSTOMER') {
        throw new Error(`Account ${accountId} does not own a customer wallet`);
      }
      const customerEntries = await this.repository.readEntries(customer.id, manager);
      let fundingWalletId: string;
      let availableFunding: Money | undefined;

      if (request.method === 'card') {
        fundingWalletId = (await this.repository.findSystemWallet(null, manager)).id;
      } else {
        if (!request.agentAccountId) {
          throw new Error('Agent account is required for agent cash top-ups');
        }
        const agent = await this.repository.findAgentWallet(request.agentAccountId, manager);
        await this.repository.lockWallet(agent.id, manager);
        fundingWalletId = agent.id;
        const agentEntries = await this.repository.readEntries(agent.id, manager);
        availableFunding = deriveBalances(agentEntries, agent.id).available;
      }

      const postings = createTopUp({
        customerWalletId: customer.id,
        fundingWalletId,
        amount: request.amount,
        method: request.method,
        actorId: request.actorId,
        availableFunding,
      });
      await this.repository.append(postings, manager);
      return deriveBalances(
        [...customerEntries, ...postings],
        customer.id,
      );
    });
  }

  getBalance(accountId: string, transaction?: WalletTransaction): Promise<WalletBalances> {
    return this.withTransaction(transaction, async (manager) => {
      const wallet = await this.repository.findWalletByAccount(accountId, manager);
      const entries = await this.repository.readEntries(wallet.id, manager);
      return deriveBalances(entries, wallet.id);
    });
  }

  getHistory(
    accountId: string,
    transaction?: WalletTransaction,
  ): Promise<WalletHistoryEntry[]> {
    return this.withTransaction(transaction, async (manager) => {
      const wallet = await this.repository.findWalletByAccount(accountId, manager);
      return this.repository.readEntries(wallet.id, manager);
    });
  }

  hold(input: HoldRequest, transaction?: WalletTransaction): Promise<void> {
    return this.withTransaction(transaction, async (manager) => {
      await this.repository.lockWallet(input.customerWalletId, manager);
      const entries = await this.repository.readEntries(input.customerWalletId, manager);
      const available = deriveBalances(entries, input.customerWalletId).available;
      const postings = createHold({ ...input, available });
      await this.repository.append(postings, manager);
    });
  }

  charge(input: ChargeRequest, transaction?: WalletTransaction): Promise<void> {
    return this.withTransaction(transaction, async (manager) => {
      await this.repository.lockWallet(input.customerWalletId, manager);
      const entries = await this.repository.readEntries(input.customerWalletId, manager);
      const heldBalance = deriveBalances(entries, input.customerWalletId).held;
      await this.repository.append(createCharge({ ...input, heldBalance }), manager);
    });
  }

  release(input: ReleaseRequest, transaction?: WalletTransaction): Promise<void> {
    return this.withTransaction(transaction, async (manager) => {
      await this.repository.lockWallet(input.customerWalletId, manager);
      const entries = await this.repository.readEntries(input.customerWalletId, manager);
      const heldBalance = deriveBalances(entries, input.customerWalletId).held;
      await this.repository.append(createRelease({ ...input, heldBalance }), manager);
    });
  }

  refund(input: ReleaseRequest, transaction?: WalletTransaction): Promise<void> {
    return this.release(input, transaction);
  }

  private withTransaction<T>(
    transaction: WalletTransaction | undefined,
    work: (manager: WalletTransaction) => Promise<T>,
  ): Promise<T> {
    return withTransaction(transaction, work, (run) =>
      this.repository.transaction(run),
    );
  }
}
