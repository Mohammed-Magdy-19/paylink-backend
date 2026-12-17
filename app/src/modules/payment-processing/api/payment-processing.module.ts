import { DynamicModule, Module, type Provider } from '@nestjs/common';
import { AccountsWalletModule } from '../../accounts-wallet';
import { BillerCatalogModule } from '../../biller-catalog';
import {
  type BillerAdapter,
  BillerIntegrationModule,
  FakeBillerAdapter,
} from '../../biller-integration';
import { FeesCommissionsModule } from '../../fees-commissions';
import { RolesGuard } from '../../../shared';
import { PayBillService } from '../application/pay-bill.service';
import { PaymentStateService } from '../application/payment-state.service';
import {
  PAYMENT_PROCESSING_REPOSITORY,
  type PaymentProcessingRepository,
} from '../application/ports/payment-processing.repository.port';
import { PAYMENT_STATE_REPOSITORY } from '../application/ports/payment-state.repository.port';
import { InMemoryPaymentProcessingRepository } from '../infrastructure/in-memory-payment-processing.repository';
import { InMemoryPaymentStateRepository } from '../infrastructure/in-memory-payment-state.repository';
import { PrismaPaymentProcessingRepository } from '../infrastructure/prisma-payment-processing.repository';
import { PaymentsController } from './payments.controller';

export interface PaymentProcessingModuleOptions {
  readonly repository?: PaymentProcessingRepository;
  readonly useInMemory?: boolean;
  readonly billerAdapters?: readonly BillerAdapter[];
}

function createDefaultFakeBillerAdapters(): readonly BillerAdapter[] {
  return [
    new FakeBillerAdapter('ELECTROCO', { supportsInquiry: true }),
    new FakeBillerAdapter('AQUACO', { supportsInquiry: true }),
    new FakeBillerAdapter('TOPUPNET', { supportsInquiry: false }),
    new FakeBillerAdapter('NETCO', { supportsInquiry: false }),
  ];
}

// Preserves B2's standalone DI configuration while exposing register() for full B4a orchestration.
@Module({
  providers: [
    {
      provide: PAYMENT_STATE_REPOSITORY,
      useClass: InMemoryPaymentStateRepository,
    },
    PaymentStateService,
  ],
  exports: [PaymentStateService, PAYMENT_STATE_REPOSITORY],
})
export class PaymentProcessingModule {
  static register(
    options: PaymentProcessingModuleOptions = {},
  ): DynamicModule {
    const adapters =
      options.billerAdapters && options.billerAdapters.length > 0
        ? options.billerAdapters
        : createDefaultFakeBillerAdapters();

    const repositoryProvider: Provider = options.repository
      ? {
          provide: PAYMENT_PROCESSING_REPOSITORY,
          useValue: options.repository,
        }
      : options.useInMemory
        ? {
            provide: PAYMENT_PROCESSING_REPOSITORY,
            useClass: InMemoryPaymentProcessingRepository,
          }
        : {
            provide: PAYMENT_PROCESSING_REPOSITORY,
            useClass: PrismaPaymentProcessingRepository,
          };

    return {
      module: PaymentProcessingModule,
      imports: [
        AccountsWalletModule,
        BillerCatalogModule,
        FeesCommissionsModule,
        BillerIntegrationModule.register(adapters),
      ],
      controllers: [PaymentsController],
      providers: [
        RolesGuard,
        {
          provide: PAYMENT_STATE_REPOSITORY,
          useClass: InMemoryPaymentStateRepository,
        },
        PaymentStateService,
        repositoryProvider,
        PayBillService,
      ],
      exports: [
        PaymentStateService,
        PAYMENT_STATE_REPOSITORY,
        PayBillService,
        PAYMENT_PROCESSING_REPOSITORY,
      ],
    };
  }
}
