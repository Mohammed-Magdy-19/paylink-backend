import { Inject, Injectable } from '@nestjs/common';
import { Money } from '../../../shared';
import {
  AuditService,
  type AuditActorRole,
  type AuditRecordInput,
  withTransaction,
} from '../../../shared/db';
import type {
  ChargeInput,
  HoldInput,
  LedgerPosting,
  LedgerRecord,
  RefundCompletedInput,
  ReleaseInput,
  WalletBalances,
} from '../domain/ledger';
import {
  charge as createCharge,
  deriveBalances,
  hold as createHold,
  refundCompleted as createRefundCompleted,
  release as createRelease,
  topUp as createTopUp,
} from '../domain/ledger';
import {
  WALLET_REPOSITORY,
  type WalletRepository,
  type WalletTransaction,
} from './wallet-repository';

export interface TopUpRequest {
  amount: string;
  method: 'card' | 'agent_cash';
  actorId: string;
  actorRole: AuditActorRole;
  agentAccountId?: string;
}

export type HoldRequest = Omit<HoldInput, 'available'> & {
  actorRole: AuditActorRole;
};
export type ChargeRequest = Omit<ChargeInput, 'heldBalance'> & {
  actorRole: AuditActorRole;
};
export type ReleaseRequest = Omit<ReleaseInput, 'heldBalance'> & {
  actorRole: AuditActorRole;
};
export type RefundCompletedRequest = RefundCompletedInput & {
  actorRole: AuditActorRole;
};

export type WalletHistoryEntry = LedgerRecord;

type WalletMovementAction =
  | 'TOP_UP'
  | 'HOLD'
  | 'SETTLE'
  | 'RELEASE_HOLD'
  | 'REFUND';

@Injectable()
export class WalletService {
  constructor(
    @Inject(WALLET_REPOSITORY) private readonly repository: WalletRepository,
    private readonly audit: AuditService,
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
      await this.auditPostings(
        postings,
        request.actorRole,
        'TOP_UP',
        manager,
      );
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
      await this.auditPostings(
        postings,
        input.actorRole,
        'HOLD',
        manager,
      );
    });
  }

  charge(input: ChargeRequest, transaction?: WalletTransaction): Promise<void> {
    return this.withTransaction(transaction, async (manager) => {
      await this.repository.lockWallet(input.customerWalletId, manager);
      const entries = await this.repository.readEntries(input.customerWalletId, manager);
      const heldBalance = deriveBalances(entries, input.customerWalletId).held;
      const postings = createCharge({ ...input, heldBalance });
      await this.repository.append(postings, manager);
      await this.auditPostings(
        postings,
        input.actorRole,
        'SETTLE',
        manager,
      );
    });
  }

  release(input: ReleaseRequest, transaction?: WalletTransaction): Promise<void> {
    return this.releaseHeldFunds(input, transaction, 'RELEASE_HOLD');
  }

  refund(input: ReleaseRequest, transaction?: WalletTransaction): Promise<void> {
    return this.releaseHeldFunds(input, transaction, 'REFUND');
  }

  refundCompleted(
    input: RefundCompletedRequest,
    transaction?: WalletTransaction,
  ): Promise<void> {
    return this.withTransaction(transaction, async (manager) => {
      await this.repository.lockWallet(input.customerWalletId, manager);
      const postings = createRefundCompleted(input);
      await this.repository.append(postings, manager);
      await this.auditPostings(
        postings,
        input.actorRole,
        'REFUND',
        manager,
      );
    });
  }

  private releaseHeldFunds(
    input: ReleaseRequest,
    transaction: WalletTransaction | undefined,
    action: 'RELEASE_HOLD' | 'REFUND',
  ): Promise<void> {
    return this.withTransaction(transaction, async (manager) => {
      await this.repository.lockWallet(input.customerWalletId, manager);
      const entries = await this.repository.readEntries(input.customerWalletId, manager);
      const heldBalance = deriveBalances(entries, input.customerWalletId).held;
      const postings = createRelease({ ...input, heldBalance });
      await this.repository.append(postings, manager);
      await this.auditPostings(
        postings,
        input.actorRole,
        action,
        manager,
      );
    });
  }

  private async auditPostings(
    postings: readonly LedgerPosting[],
    actorRole: AuditActorRole,
    action: WalletMovementAction,
    transaction: WalletTransaction,
  ): Promise<void> {
    for (const posting of postings) {
      const record: AuditRecordInput = {
        actorId: posting.actorId,
        actorRole,
        action: `LEDGER_${action}_${posting.ledgerAccount}_${posting.direction}`,
        entityType: 'wallet',
        entityId: posting.walletId,
        correlationId: posting.paymentId ?? undefined,
        reason: posting.reason,
        relatedReference: posting.paymentId ?? posting.walletId,
        afterValue: `${posting.direction} ${posting.amount.toString()} ${posting.ledgerAccount}`,
      };
      await this.audit.append(record, transaction);
    }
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
