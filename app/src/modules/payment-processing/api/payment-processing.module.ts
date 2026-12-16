import { Module } from '@nestjs/common';
import { PaymentStateService } from '../application/payment-state.service';
import { PAYMENT_STATE_REPOSITORY } from '../application/ports/payment-state.repository.port';
import { InMemoryPaymentStateRepository } from '../infrastructure/in-memory-payment-state.repository';

// No HTTP controller in B2: payment endpoints belong to B4a and B5.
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
export class PaymentProcessingModule {}
