import { DynamicModule, Module, type Provider } from '@nestjs/common';
import { AccountsWalletModule } from '../../accounts-wallet';
import { BillerCatalogModule } from '../../biller-catalog';
import {
  type BillerAdapter,
  BillerIntegrationModule,
  FakeBillerAdapter,
} from '../../biller-integration';
import { FeesCommissionsModule } from '../../fees-commissions';
import {
  FRAUD_ACCOUNT_READER,
  FRAUD_CONFIG_PROVIDER,
  FRAUD_HANDLERS,
  FraudChecksModule,
  FraudChecksService,
  PAYMENT_ACTIVITY_READER,
  VELOCITY_BLOCK_STORE,
  type FraudAccountReader,
  type FraudCheckHandler,
  type FraudConfigProvider,
  type PaymentActivityReader,
  type VelocityBlockStore,
} from '../../fraud-checks';
import { RolesGuard } from '../../../shared';
import { PayBillService } from '../application/pay-bill.service';
import { PaymentStateService } from '../application/payment-state.service';
import { SupportPaymentsService } from '../application/support-payments.service';
import {
  PAYMENT_PROCESSING_REPOSITORY,
  type PaymentProcessingRepository,
} from '../application/ports/payment-processing.repository.port';
import { PAYMENT_STATE_REPOSITORY } from '../application/ports/payment-state.repository.port';
import {
  REFUND_REQUEST_REPOSITORY,
  type RefundRequestRepository,
} from '../application/ports/refund-request.repository.port';
import { InMemoryPaymentProcessingRepository } from '../infrastructure/in-memory-payment-processing.repository';
import { InMemoryPaymentStateRepository } from '../infrastructure/in-memory-payment-state.repository';
import { InMemoryRefundRequestRepository } from '../infrastructure/in-memory-refund-request.repository';
import { PaymentProcessingActivityReader } from '../infrastructure/payment-processing-activity.reader';
import { PrismaPaymentProcessingRepository } from '../infrastructure/prisma-payment-processing.repository';
import { PrismaRefundRequestRepository } from '../infrastructure/prisma-refund-request.repository';
import { PaymentsController } from './payments.controller';
import { SupportPaymentsController } from './support-payments.controller';

export interface PaymentProcessingModuleOptions {
  readonly repository?: PaymentProcessingRepository;
  readonly refundRequestRepository?: RefundRequestRepository;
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

    const refundRepositoryProvider: Provider = options.refundRequestRepository
      ? {
          provide: REFUND_REQUEST_REPOSITORY,
          useValue: options.refundRequestRepository,
        }
      : options.useInMemory
        ? {
            provide: REFUND_REQUEST_REPOSITORY,
            useClass: InMemoryRefundRequestRepository,
          }
        : {
            provide: REFUND_REQUEST_REPOSITORY,
            useClass: PrismaRefundRequestRepository,
          };

    return {
      module: PaymentProcessingModule,
      imports: [
        AccountsWalletModule,
        BillerCatalogModule,
        FeesCommissionsModule,
        FraudChecksModule,
        BillerIntegrationModule.register(adapters),
      ],
      controllers: [PaymentsController, SupportPaymentsController],
      providers: [
        RolesGuard,
        {
          provide: PAYMENT_STATE_REPOSITORY,
          useClass: InMemoryPaymentStateRepository,
        },
        PaymentStateService,
        repositoryProvider,
        refundRepositoryProvider,
        {
          provide: PAYMENT_ACTIVITY_READER,
          useClass: PaymentProcessingActivityReader,
        },
        {
          provide: FraudChecksService,
          useFactory: (
            configProvider: FraudConfigProvider,
            accountReader: FraudAccountReader,
            activityReader: PaymentActivityReader,
            velocityBlockStore: VelocityBlockStore,
            handlers: readonly FraudCheckHandler[],
          ) =>
            new FraudChecksService(
              configProvider,
              accountReader,
              activityReader,
              velocityBlockStore,
              handlers,
            ),
          inject: [
            FRAUD_CONFIG_PROVIDER,
            FRAUD_ACCOUNT_READER,
            PAYMENT_ACTIVITY_READER,
            VELOCITY_BLOCK_STORE,
            FRAUD_HANDLERS,
          ],
        },
        PayBillService,
        SupportPaymentsService,
      ],
      exports: [
        PaymentStateService,
        PAYMENT_STATE_REPOSITORY,
        PayBillService,
        PAYMENT_PROCESSING_REPOSITORY,
        SupportPaymentsService,
        REFUND_REQUEST_REPOSITORY,
      ],
    };
  }
}
