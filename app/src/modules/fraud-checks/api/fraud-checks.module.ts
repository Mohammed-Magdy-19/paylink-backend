import { Module } from '@nestjs/common';
import { AccountsWalletModule } from '@modules/accounts-wallet';
import {
  CONFIG_STORE,
  ConfigService,
  InMemoryConfigStore,
} from '../../../shared';
import { FraudChecksService } from '../application/fraud-checks.service';
import {
  FRAUD_ACCOUNT_READER,
  FRAUD_CONFIG_PROVIDER,
  FRAUD_HANDLERS,
  PAYMENT_ACTIVITY_READER,
  VELOCITY_BLOCK_STORE,
} from '../application/ports/fraud-checks.ports';
import { BlockedAccountHandler } from '../domain/handlers/blocked-account.handler';
import { DailyLimitHandler } from '../domain/handlers/daily-limit.handler';
import { MaximumAmountHandler } from '../domain/handlers/maximum-amount.handler';
import { MinimumAmountHandler } from '../domain/handlers/minimum-amount.handler';
import { VelocityHandler } from '../domain/handlers/velocity.handler';
import { AccountsWalletFraudAccountReader } from '../infrastructure/accounts-wallet-fraud-account.reader';
import { ConfigFraudConfigProvider } from '../infrastructure/config-fraud-config.provider';
import {
  InMemoryPaymentActivityReader,
  InMemoryVelocityBlockStore,
} from '../infrastructure/in-memory-payment-activity.reader';

@Module({
  imports: [AccountsWalletModule],
  providers: [
    MinimumAmountHandler,
    MaximumAmountHandler,
    DailyLimitHandler,
    VelocityHandler,
    BlockedAccountHandler,
    {
      provide: FRAUD_HANDLERS,
      useFactory: (
        minHandler: MinimumAmountHandler,
        maxHandler: MaximumAmountHandler,
        dailyHandler: DailyLimitHandler,
        velocityHandler: VelocityHandler,
        blockedHandler: BlockedAccountHandler,
      ) => [
        minHandler,
        maxHandler,
        dailyHandler,
        velocityHandler,
        blockedHandler,
      ],
      inject: [
        MinimumAmountHandler,
        MaximumAmountHandler,
        DailyLimitHandler,
        VelocityHandler,
        BlockedAccountHandler,
      ],
    },
    {
      provide: CONFIG_STORE,
      useFactory: () => new InMemoryConfigStore(),
    },
    ConfigService,
    {
      provide: FRAUD_CONFIG_PROVIDER,
      useClass: ConfigFraudConfigProvider,
    },
    {
      provide: FRAUD_ACCOUNT_READER,
      useClass: AccountsWalletFraudAccountReader,
    },
    {
      provide: PAYMENT_ACTIVITY_READER,
      useClass: InMemoryPaymentActivityReader,
    },
    {
      provide: VELOCITY_BLOCK_STORE,
      useClass: InMemoryVelocityBlockStore,
    },
    FraudChecksService,
  ],
  exports: [
    FraudChecksService,
    FRAUD_HANDLERS,
    FRAUD_CONFIG_PROVIDER,
    FRAUD_ACCOUNT_READER,
    PAYMENT_ACTIVITY_READER,
    VELOCITY_BLOCK_STORE,
  ],
})
export class FraudChecksModule {}
