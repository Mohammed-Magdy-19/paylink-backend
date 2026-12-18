import { Module } from '@nestjs/common';
import {
  CONFIG_STORE,
  ConfigService,
  InMemoryConfigStore,
  PostgresConfigStore,
} from '../../../shared';
import { PrismaService } from '../../../shared/db';
import { FeeCalculatorService } from '../application/fee-calculator.service';
import {
  FEE_STRATEGIES,
  FeeStrategyResolver,
} from '../application/fee-strategy.resolver';
import { FEE_CONFIG_PROVIDER } from '../application/ports/fee-config.port';
import { FixedFeeStrategy } from '../domain/fixed-fee.strategy';
import { PercentageFeeStrategy } from '../domain/percentage-fee.strategy';
import { PromotionFeeStrategy } from '../domain/promotion-fee.strategy';
import { TieredFeeStrategy } from '../domain/tiered-fee.strategy';
import { ConfigFeeConfigProvider } from '../infrastructure/config-fee-config.provider';

// No HTTP controller in B1: the bill-inquiry endpoint belongs to B4a.
@Module({
  providers: [
    FixedFeeStrategy,
    PercentageFeeStrategy,
    TieredFeeStrategy,
    PromotionFeeStrategy,
    {
      provide: FEE_STRATEGIES,
      useFactory: (
        fixed: FixedFeeStrategy,
        percentage: PercentageFeeStrategy,
        tiered: TieredFeeStrategy,
        promotion: PromotionFeeStrategy,
      ) => [fixed, percentage, tiered, promotion],
      inject: [
        FixedFeeStrategy,
        PercentageFeeStrategy,
        TieredFeeStrategy,
        PromotionFeeStrategy,
      ],
    },
    {
      provide: CONFIG_STORE,
      useFactory: (prisma?: PrismaService) =>
        process.env.DATABASE_URL && prisma
          ? new PostgresConfigStore(prisma)
          : new InMemoryConfigStore(),
      inject: [{ token: PrismaService, optional: true }],
    },
    ConfigService,
    {
      provide: FEE_CONFIG_PROVIDER,
      useClass: ConfigFeeConfigProvider,
    },
    FeeStrategyResolver,
    FeeCalculatorService,
  ],
  exports: [
    FeeCalculatorService,
    FeeStrategyResolver,
    FEE_CONFIG_PROVIDER,
    FEE_STRATEGIES,
  ],
})
export class FeesCommissionsModule {}
