import type { EntityManager } from 'typeorm';
import type {
  ChargeInput,
  LedgerRecord,
  ReleaseInput,
  TopUpInput,
  WalletBalances,
} from '../domain/ledger';
import type { WalletRepository } from './wallet-repository';

export interface TopUpRequest {
  amount: string;
  method: 'card' | 'agent_cash';
  actorId: string;
  agentAccountId?: string;
}

export class WalletService {
  constructor(private readonly repository: WalletRepository) {}

  topUp(
    accountId: string,
    request: TopUpRequest,
    manager?: EntityManager,
  ): Promise<WalletBalances> {
    throw new Error('not implemented');
  }

  getBalance(accountId: string, manager?: EntityManager): Promise<WalletBalances> {
    throw new Error('not implemented');
  }

  getHistory(accountId: string, manager?: EntityManager): Promise<LedgerRecord[]> {
    throw new Error('not implemented');
  }

  hold(input: Parameters<typeof holdOperation>[0], manager?: EntityManager): Promise<void> {
    throw new Error('not implemented');
  }

  charge(input: ChargeInput, manager?: EntityManager): Promise<void> {
    throw new Error('not implemented');
  }

  release(input: ReleaseInput, manager?: EntityManager): Promise<void> {
    throw new Error('not implemented');
  }

  refund(input: ReleaseInput, manager?: EntityManager): Promise<void> {
    throw new Error('not implemented');
  }
}

import { hold as holdOperation } from '../domain/ledger';
export type { WalletRepository } from './wallet-repository';
