import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  ForbiddenException,
  UseGuards,
} from '@nestjs/common';
import {
  CurrentUser,
  Roles,
  RolesGuard,
  type AuthenticatedIdentity,
} from '../../../shared';
import { TopUpDto } from './top-up.dto';
import { WalletService } from '../application/wallet.service';
import type { LedgerRecord, WalletBalances } from '../domain/ledger';

@Controller('accounts/:accountId/wallet')
@UseGuards(RolesGuard)
export class WalletController {
  constructor(private readonly service: WalletService) {}

  @Get()
  @Roles('customer')
  async getBalance(
    @Param('accountId') accountId: string,
    @CurrentUser() identity: AuthenticatedIdentity,
  ): Promise<{ available: string; held: string }> {
    assertOwnAccount(accountId, identity);
    return balanceResponse(await this.service.getBalance(accountId));
  }

  @Get('history')
  @Roles('customer')
  async getHistory(
    @Param('accountId') accountId: string,
    @CurrentUser() identity: AuthenticatedIdentity,
  ): Promise<Array<{
    id: string;
    type: string;
    amount: string;
    date: string;
    paymentId: string | null;
  }>> {
    assertOwnAccount(accountId, identity);
    const history = await this.service.getHistory(accountId);
    return history.map(historyResponse);
  }

  @Post('top-ups')
  @Roles('customer', 'agent')
  async topUp(
    @Param('accountId') accountId: string,
    @Body() dto: TopUpDto,
    @CurrentUser() identity: AuthenticatedIdentity,
  ): Promise<{ available: string; held: string }> {
    if (identity.role === 'customer') {
      assertOwnAccount(accountId, identity);
      if (dto.method === 'agent_cash') {
        throw new ForbiddenException('Agent role is required for agent cash top-ups');
      }
    } else if (dto.method !== 'agent_cash') {
      throw new ForbiddenException('Agent cash top-ups require the agent role');
    }

    const agentAccountId =
      dto.method === 'agent_cash' ? identity.accountId : undefined;
    const balances = await this.service.topUp(accountId, {
      ...dto,
      actorId: identity.accountId,
      actorRole: identity.role,
      agentAccountId,
    });
    return balanceResponse(balances);
  }
}

function assertOwnAccount(
  accountId: string,
  identity: AuthenticatedIdentity,
): void {
  if (identity.accountId !== accountId) {
    throw new ForbiddenException('Customers may only access their own account');
  }
}

function balanceResponse(
  balances: WalletBalances,
): { available: string; held: string } {
  return {
    available: balances.available.toString(),
    held: balances.held.toString(),
  };
}

function historyResponse(entry: LedgerRecord): {
  id: string;
  type: string;
  amount: string;
  date: string;
  paymentId: string | null;
} {
  return {
    id: entry.id,
    type: entry.ledgerAccount,
    amount: entry.amount.toString(),
    date: entry.createdAt,
    paymentId: entry.paymentId,
  };
}
