import { Body, Controller, Get, Headers, Param, Post } from '@nestjs/common';
import { TopUpDto } from './top-up.dto';
import { WalletService } from '../application/wallet.service';

@Controller('accounts/:accountId/wallet')
export class WalletController {
  constructor(private readonly service: WalletService) {}

  @Get()
  getBalance(@Param('accountId') accountId: string): Promise<unknown> {
    return this.service.getBalance(accountId);
  }

  @Get('history')
  getHistory(@Param('accountId') accountId: string): Promise<unknown> {
    return this.service.getHistory(accountId);
  }

  @Post('top-ups')
  topUp(
    @Param('accountId') accountId: string,
    @Body() dto: TopUpDto,
    @Headers('x-agent-account-id') agentAccountId?: string,
  ): Promise<unknown> {
    return this.service.topUp(accountId, {
      ...dto,
      actorId: accountId,
      agentAccountId,
    });
  }
}
