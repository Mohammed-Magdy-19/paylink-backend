import { Body, Controller, HttpCode, NotFoundException, Post } from '@nestjs/common';
import { CallbackResult, TopUpNetCallbackService } from './topupnet-callback.service';
import { SendCallbackDto } from './topupnet.dto';
import { TopUpNetStore } from './topupnet.store';

// Test control: make TopUpNet send a callback now, for example a "failed" one
// after autoCallback was switched off, or the same callbackId a second time.
// It is not behind the failure-switch middleware, so it works while DOWN.
@Controller('_control/callbacks')
export class TopUpNetControlController {
  constructor(
    private readonly store: TopUpNetStore,
    private readonly callbacks: TopUpNetCallbackService,
  ) {}

  @Post()
  @HttpCode(200)
  send(@Body() dto: SendCallbackDto): Promise<CallbackResult> {
    const record = this.store.find(dto.paymentReference);
    if (!record) {
      throw new NotFoundException({
        errorCode: 'TN_PAYMENT_NOT_FOUND',
        message: 'Top-up not found',
      });
    }
    return this.callbacks.send(record, dto.status, dto.reasonCode ?? null, dto.callbackId);
  }
}
