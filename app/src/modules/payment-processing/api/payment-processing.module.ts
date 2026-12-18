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
import {
  CONFIG_STORE,
  ConfigService,
  InMemoryConfigStore,
  PostgresConfigStore,
  RolesGuard,
} from '../../../shared';
import { PrismaService } from '../../../shared/db';
import { PayBillService } from '../application/pay-bill.service';
import { RetrySchedulerService } from '../application/retry-scheduler.service';
import { TopUpNetCallbackService } from '../application/topupnet-callback.service';
import { PaymentStateService } from '../application/payment-state.service';
import { PaymentReconciliationService } from '../application/payment-reconciliation.service';
import { SupportPaymentsService } from '../application/support-payments.service';
import {
  PAYMENT_CALLBACK_REPOSITORY,
  type PaymentCallbackRepository,
} from '../application/ports/payment-callback.repository.port';
import {
  PAYMENT_PROCESSING_REPOSITORY,
  type PaymentProcessingRepository,
} from '../application/ports/payment-processing.repository.port';
import { PAYMENT_STATE_REPOSITORY } from '../application/ports/payment-state.repository.port';
import {
  REFUND_REQUEST_REPOSITORY,
  type RefundRequestRepository,
} from '../application/ports/refund-request.repository.port';
import {
  RETRY_ATTEMPT_REPOSITORY,
  type RetryAttemptRepository,
} from '../application/ports/retry-attempt.repository.port';
import { InMemoryPaymentCallbackRepository } from '../infrastructure/in-memory-payment-callback.repository';
import { InMemoryPaymentProcessingRepository } from '../infrastructure/in-memory-payment-processing.repository';
import { PrismaPaymentCallbackRepository } from '../infrastructure/prisma-payment-callback.repository';
import { InMemoryPaymentStateRepository } from '../infrastructure/in-memory-payment-state.repository';
import { InMemoryRefundRequestRepository } from '../infrastructure/in-memory-refund-request.repository';
import { PaymentProcessingActivityReader } from '../infrastructure/payment-processing-activity.reader';
import { PrismaPaymentProcessingRepository } from '../infrastructure/prisma-payment-processing.repository';
import { PrismaRefundRequestRepository } from '../infrastructure/prisma-refund-request.repository';
import { InMemoryRetryAttemptRepository } from '../infrastructure/in-memory-retry-attempt.repository';
import { PrismaRetryAttemptRepository } from '../infrastructure/prisma-retry-attempt.repository';
import { CallbacksController } from './callbacks.controller';
import { PaymentsController } from './payments.controller';
import { SupportPaymentsController } from './support-payments.controller';

export interface PaymentProcessingModuleOptions {
  readonly repository?: PaymentProcessingRepository;
  readonly refundRequestRepository?: RefundRequestRepository;
  readonly callbackRepository?: PaymentCallbackRepository;
  readonly retryAttemptRepository?: RetryAttemptRepository;
  readonly configService?: ConfigService;
  readonly useInMemory?: boolean;
  readonly useRealBillersFromEnv?: boolean;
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
    const useInMemory =
      options.useInMemory ??
      options.repository instanceof InMemoryPaymentProcessingRepository;

    const repositoryProvider: Provider = options.repository
      ? {
          provide: PAYMENT_PROCESSING_REPOSITORY,
          useValue: options.repository,
        }
      : useInMemory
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
      : useInMemory
        ? {
            provide: REFUND_REQUEST_REPOSITORY,
            useClass: InMemoryRefundRequestRepository,
          }
        : {
            provide: REFUND_REQUEST_REPOSITORY,
            useClass: PrismaRefundRequestRepository,
          };

    const callbackRepositoryProvider: Provider = options.callbackRepository
      ? {
          provide: PAYMENT_CALLBACK_REPOSITORY,
          useValue: options.callbackRepository,
        }
      : useInMemory
        ? {
            provide: PAYMENT_CALLBACK_REPOSITORY,
            useClass: InMemoryPaymentCallbackRepository,
          }
        : {
            provide: PAYMENT_CALLBACK_REPOSITORY,
            useClass: PrismaPaymentCallbackRepository,
          };

    const retryRepositoryProvider: Provider = options.retryAttemptRepository
      ? {
          provide: RETRY_ATTEMPT_REPOSITORY,
          useValue: options.retryAttemptRepository,
        }
      : useInMemory
        ? {
            provide: RETRY_ATTEMPT_REPOSITORY,
            useClass: InMemoryRetryAttemptRepository,
          }
        : {
            provide: RETRY_ATTEMPT_REPOSITORY,
            useClass: PrismaRetryAttemptRepository,
          };

    const configProviders: Provider[] = options.configService
      ? [
          {
            provide: ConfigService,
            useValue: options.configService,
          },
        ]
      : useInMemory
        ? [
            {
              provide: CONFIG_STORE,
              useValue: new InMemoryConfigStore([
                { key: 'biller.retry.first', value: '1', valueType: 'duration' },
                { key: 'biller.retry.second', value: '5', valueType: 'duration' },
                { key: 'biller.retry.third', value: '15', valueType: 'duration' },
              ]),
            },
            ConfigService,
          ]
        : [
            {
              provide: CONFIG_STORE,
              useFactory: (prisma: PrismaService) =>
                new PostgresConfigStore(prisma),
              inject: [PrismaService],
            },
            ConfigService,
          ];

    const billerIntegrationImport =
      options.billerAdapters && options.billerAdapters.length > 0
        ? BillerIntegrationModule.register(options.billerAdapters)
        : options.useRealBillersFromEnv
          ? BillerIntegrationModule.registerFromEnv()
          : BillerIntegrationModule.register(
              createDefaultFakeBillerAdapters(),
            );

    return {
      module: PaymentProcessingModule,
      imports: [
        AccountsWalletModule,
        BillerCatalogModule,
        FeesCommissionsModule,
        FraudChecksModule,
        billerIntegrationImport,
      ],
      controllers: [
        PaymentsController,
        SupportPaymentsController,
        CallbacksController,
      ],
      providers: [
        RolesGuard,
        {
          provide: PAYMENT_STATE_REPOSITORY,
          useClass: InMemoryPaymentStateRepository,
        },
        PaymentStateService,
        repositoryProvider,
        refundRepositoryProvider,
        callbackRepositoryProvider,
        retryRepositoryProvider,
        ...configProviders,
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
        PaymentReconciliationService,
        RetrySchedulerService,
        TopUpNetCallbackService,
        SupportPaymentsService,
      ],
      exports: [
        PaymentStateService,
        PAYMENT_STATE_REPOSITORY,
        PayBillService,
        PaymentReconciliationService,
        RetrySchedulerService,
        PAYMENT_PROCESSING_REPOSITORY,
        RETRY_ATTEMPT_REPOSITORY,
        SupportPaymentsService,
        REFUND_REQUEST_REPOSITORY,
        PAYMENT_CALLBACK_REPOSITORY,
        TopUpNetCallbackService,
      ],
    };
  }
}
