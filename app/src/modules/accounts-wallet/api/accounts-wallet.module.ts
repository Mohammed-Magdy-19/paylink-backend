import { Module } from '@nestjs/common';
import { RolesGuard } from '../../../shared';
import { DatabaseModule } from '../../../shared/db';
import { AccountsService } from '../application/accounts.service';
import { ACCOUNTS_REPOSITORY } from '../application/accounts-repository';
import { WALLET_REPOSITORY } from '../application/wallet-repository';
import { WalletService } from '../application/wallet.service';
import { PrismaAccountsRepository } from '../infrastructure/prisma-accounts.repository';
import { PrismaWalletRepository } from '../infrastructure/prisma-wallet.repository';
import { AccountsController } from './accounts.controller';
import { WalletController } from './wallet.controller';

@Module({
  imports: [DatabaseModule],
  controllers: [AccountsController, WalletController],
  providers: [
    RolesGuard,
    AccountsService,
    WalletService,
    {
      provide: ACCOUNTS_REPOSITORY,
      useClass: PrismaAccountsRepository,
    },
    {
      provide: WALLET_REPOSITORY,
      useClass: PrismaWalletRepository,
    },
  ],
  exports: [AccountsService, WalletService, ACCOUNTS_REPOSITORY, WALLET_REPOSITORY],
})
export class AccountsWalletModule {}
