import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
} from '@nestjs/common';
import { TopUpDto } from './top-up.dto';
import { WalletService } from '../application/wallet.service';
import type { LedgerRecord, WalletBalances } from '../domain/ledger';

@Controller('accounts/:accountId/wallet')
export class WalletController {
  constructor(private readonly service: WalletService) {}

  @Get()
  async getBalance(
    @Param('accountId') accountId: string,
  ): Promise<{ available: string; held: string }> {
    return balanceResponse(await this.service.getBalance(accountId));
  }

  @Get('history')
  async getHistory(
    @Param('accountId') accountId: string,
  ): Promise<Array<{
    id: string;
    type: string;
    amount: string;
    date: string;
    paymentId: string | null;
  }>> {
    const history = await this.service.getHistory(accountId);
    return history.map(historyResponse);
  }

  @Post('top-ups')
  async topUp(
    @Param('accountId') accountId: string,
    @Body() dto: TopUpDto,
    @Headers('x-agent-account-id') agentAccountId?: string,
  ): Promise<{ available: string; held: string }> {
    if (dto.method === 'agent_cash' && !agentAccountId) {
      throw new BadRequestException(
        'x-agent-account-id is required for agent cash top-ups',
      );
    }
    const balances = await this.service.topUp(accountId, {
      ...dto,
      actorId: agentAccountId ?? accountId,
      agentAccountId,
    });
    return balanceResponse(balances);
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
