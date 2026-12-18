import { DynamicModule, Module, type Provider } from '@nestjs/common';
import { BillerCatalogModule } from '../../biller-catalog';
import { PaymentProcessingModule } from '../../payment-processing';
import type { PaymentProcessingModuleOptions } from '../../payment-processing';
import { DatabaseModule } from '../../../shared/db';
import {
  EventsModule,
  PROCESSED_EVENT_STORE,
  PrismaProcessedEventStore,
} from '../../../shared/events';
import { ReconciliationBrokerConsumer } from '../application/reconciliation-broker.consumer';
import { ReconciliationDispatchJobService } from '../application/reconciliation-dispatch-job.service';
import { ReconciliationDispatchService } from '../application/reconciliation-dispatch.service';
import { ReconciliationJobService } from '../application/reconciliation-job.service';
import { ReconciliationPipelineService } from '../application/reconciliation-pipeline.service';
import {
  RECONCILIATION_ITEM_REPOSITORY,
} from '../application/ports/reconciliation-item.repository.port';
import {
  RECONCILIATION_LOCK_REPOSITORY,
} from '../application/ports/reconciliation-lock.repository.port';
import {
  SETTLEMENT_FILE_REPOSITORY,
} from '../application/ports/settlement-file.repository.port';
import {
  SETTLEMENT_PAYLOAD_STORE,
} from '../application/ports/settlement-payload-store.port';
import { ReconciliationReportService, RECONCILIATION_REPORT_SERVICE } from '../application/reconciliation-report.service';
import { ReconciliationSchedulerService, resolveReconciliationSchedulerConfig } from '../application/reconciliation-scheduler.service';
import { SettlementFileService } from '../application/settlement-file.service';
import { SettlementClassifier } from '../application/stages/settlement-classifier';
import { SettlementMatcher } from '../application/stages/settlement-matcher';
import { SettlementParser } from '../application/stages/settlement-parser';
import { SettlementReporter } from '../application/stages/settlement-reporter';
import { SettlementValidator } from '../application/stages/settlement-validator';
import { FileSystemSettlementPayloadStore } from '../infrastructure/filesystem-settlement-payload.store';
import { PrismaReconciliationItemRepository } from '../infrastructure/prisma-reconciliation-item.repository';
import { PrismaReconciliationLockRepository } from '../infrastructure/prisma-reconciliation-lock.repository';
import { PrismaSettlementFileRepository } from '../infrastructure/prisma-settlement-file.repository';
import { ReconciliationController } from './reconciliation.controller';
import {
  PAYMENT_PROCESSING_REPOSITORY,
  PaymentReconciliationService,
} from '../../payment-processing';

@Module({})
export class ReconciliationModule {
  static register(
    paymentProcessingOptions: PaymentProcessingModuleOptions = {},
  ): DynamicModule {
    const matcherProvider: Provider = {
      provide: SettlementMatcher,
      useFactory: (payments: ConstructorParameters<typeof SettlementMatcher>[0]) =>
        new SettlementMatcher(payments),
      inject: [PAYMENT_PROCESSING_REPOSITORY],
    };
    const reporterProvider: Provider = {
      provide: SettlementReporter,
      useFactory: (
        repository: ConstructorParameters<typeof SettlementReporter>[0],
      ) => new SettlementReporter(repository),
      inject: [RECONCILIATION_ITEM_REPOSITORY],
    };
    const pipelineProvider: Provider = {
      provide: ReconciliationPipelineService,
      useFactory: (
        settlementFiles: SettlementFileService,
        payloadStorage: FileSystemSettlementPayloadStore,
        parser: SettlementParser,
        validator: SettlementValidator,
        matcher: SettlementMatcher,
        classifier: SettlementClassifier,
        reporter: SettlementReporter,
        paymentResolution: PaymentReconciliationService,
      ) =>
        new ReconciliationPipelineService({
          settlementFiles,
          payloadStorage,
          parser,
          validator,
          matcher,
          classifier,
          reporter,
          paymentResolution,
        }),
      inject: [
        SettlementFileService,
        SETTLEMENT_PAYLOAD_STORE,
        SettlementParser,
        SettlementValidator,
        SettlementMatcher,
        SettlementClassifier,
        SettlementReporter,
        PaymentReconciliationService,
      ],
    };
    const schedulerProvider: Provider = {
      provide: ReconciliationSchedulerService,
      useFactory: (job: ReconciliationDispatchJobService) => {
        const config = resolveReconciliationSchedulerConfig();
        return new ReconciliationSchedulerService(
          () => job.runScheduled(new Date(), config.timezone),
          config,
        );
      },
      inject: [ReconciliationDispatchJobService],
    };

    return {
      module: ReconciliationModule,
      imports: [
        DatabaseModule,
        EventsModule,
        BillerCatalogModule,
        PaymentProcessingModule.register(paymentProcessingOptions),
      ],
      controllers: [ReconciliationController],
      providers: [
        SettlementFileService,
        SettlementParser,
        SettlementValidator,
        SettlementClassifier,
        ReconciliationReportService,
        ReconciliationBrokerConsumer,
        ReconciliationDispatchService,
        ReconciliationDispatchJobService,
        ReconciliationJobService,
        {
          provide: PROCESSED_EVENT_STORE,
          useClass: PrismaProcessedEventStore,
        },
        matcherProvider,
        reporterProvider,
        pipelineProvider,
        schedulerProvider,
        {
          provide: SETTLEMENT_PAYLOAD_STORE,
          useFactory: () => new FileSystemSettlementPayloadStore(),
        },
        {
          provide: SETTLEMENT_FILE_REPOSITORY,
          useClass: PrismaSettlementFileRepository,
        },
        {
          provide: RECONCILIATION_ITEM_REPOSITORY,
          useClass: PrismaReconciliationItemRepository,
        },
        {
          provide: RECONCILIATION_LOCK_REPOSITORY,
          useClass: PrismaReconciliationLockRepository,
        },
        {
          provide: RECONCILIATION_REPORT_SERVICE,
          useExisting: ReconciliationReportService,
        },
      ],
      exports: [
        SettlementFileService,
        ReconciliationPipelineService,
        ReconciliationBrokerConsumer,
        ReconciliationDispatchService,
        ReconciliationDispatchJobService,
        ReconciliationJobService,
        RECONCILIATION_LOCK_REPOSITORY,
        RECONCILIATION_REPORT_SERVICE,
      ],
    };
  }
}
