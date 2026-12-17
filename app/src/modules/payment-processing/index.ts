export {
  PaymentProcessingModule,
  type PaymentProcessingModuleOptions,
} from './api/payment-processing.module';
export { PaymentsController } from './api/payments.controller';
export { PayBillDto } from './api/dto/pay-bill.dto';
export type {
  PaymentHistoryItemDto,
  PaymentResponseDto,
} from './api/dto/payment-response.dto';
export {
  PayBillService,
  type PayBillActor,
  type PayBillCommand,
  type PayBillResult,
  type WalletLookupPort,
} from './application/pay-bill.service';
export {
  PaymentStateService,
  PaymentNotFoundError,
  type CreatePaymentInput,
  type TransitionPaymentInput,
  type TransitionPaymentResult,
} from './application/payment-state.service';
export {
  PAYMENT_PROCESSING_REPOSITORY,
  type IdempotencyRecordData,
  type PaymentProcessingRepository,
  type PaymentRecord,
  type PaymentWithHistory,
  type ReserveIdempotencyInput,
  type ReserveIdempotencyResult,
} from './application/ports/payment-processing.repository.port';
export {
  PAYMENT_STATE_REPOSITORY,
  type PaymentStateRepository,
} from './application/ports/payment-state.repository.port';
export {
  computePayloadHash,
  IDEMPOTENCY_TTL_MS,
  IdempotencyConflictError,
  type IdempotencyPayloadInput,
} from './domain/idempotency';
export {
  PaymentStatus,
  ALL_PAYMENT_STATUSES,
  FINAL_PAYMENT_STATUSES,
} from './domain/payment-status';
export { PaymentTransitionEvent } from './domain/payment-transition-event';
export {
  PaymentStateMachine,
  IllegalTransitionError,
} from './domain/payment-state-machine';
export { Payment } from './domain/payment-state.entity';
export {
  PaymentStateHistoryEntry,
  type CreateHistoryEntryInput,
} from './domain/payment-state-history-entry';
export { InMemoryPaymentProcessingRepository } from './infrastructure/in-memory-payment-processing.repository';
export { PrismaPaymentProcessingRepository } from './infrastructure/prisma-payment-processing.repository';
