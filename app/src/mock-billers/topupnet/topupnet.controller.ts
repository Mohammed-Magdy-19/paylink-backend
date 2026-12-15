import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Logger,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { BillerSwitches } from '../switches/biller-switches';
import { BILLER_SWITCHES } from '../tokens';
import { TopUpNetCallbackService } from './topupnet-callback.service';
import { TopUpRequestDto } from './topupnet.dto';
import { TopUpNetStore, TopUpRecord } from './topupnet.store';

const DEFAULT_REFUSAL_CODE = 'TN_INVALID_MSISDN';

interface TopUpAccepted {
  paymentReference: string;
  billerTxId: string | null;
  status: 'accepted';
}

type TopUpStatusResponse = Omit<TopUpAccepted, 'status'> & {
  status: TopUpRecord['status'];
  reasonCode?: string | null;
};

// TopUpNet: asynchronous REST / JSON (docs/design/billers/topupnet.md).
// The 202 "accepted" is the only synchronous answer; the result follows in a
// callback. Delay and DOWN are applied by FailureSwitchMiddleware before this runs.
@Controller('v1/topups')
export class TopUpNetController {
  private readonly logger = new Logger(TopUpNetController.name);

  constructor(
    private readonly store: TopUpNetStore,
    private readonly callbacks: TopUpNetCallbackService,
    @Inject(BILLER_SWITCHES) private readonly switches: BillerSwitches,
  ) {}

  @Post()
  @HttpCode(202)
  submit(@Body() dto: TopUpRequestDto): TopUpAccepted {
    const existing = this.store.find(dto.paymentReference);
    if (existing) {
      return this.replay(existing);
    }

    const { mode, autoCallback } = this.switches.snapshot();
    if (mode === 'ERROR') {
      const code = this.switches.refusalCode(DEFAULT_REFUSAL_CODE);
      throw this.refusal(this.store.refuse(dto, code));
    }

    const record = this.store.accept(dto);
    if (autoCallback) {
      // After the 202 has been sent, so the caller sees "accepted" first.
      setImmediate(() => {
        this.callbacks.send(record, 'success', null).catch((error: unknown) => {
          this.logger.error(`Automatic callback failed: ${String(error)}`);
        });
      });
    }
    return this.accepted(record);
  }

  @Get(':paymentReference')
  status(@Param('paymentReference') paymentReference: string): TopUpStatusResponse {
    const record = this.store.find(paymentReference);
    if (!record) {
      throw new NotFoundException({
        errorCode: 'TN_PAYMENT_NOT_FOUND',
        message: 'Top-up not found',
      });
    }

    const response: TopUpStatusResponse = {
      paymentReference: record.paymentReference,
      billerTxId: record.billerTxId,
      status: record.status,
    };
    if (record.status === 'failed') {
      response.reasonCode = record.reasonCode;
    }
    return response;
  }

  // A repeated payment reference gets the first answer again, and no new callback.
  private replay(record: TopUpRecord): TopUpAccepted {
    if (record.billerTxId === null) {
      throw this.refusal(record);
    }
    return this.accepted(record);
  }

  private accepted(record: TopUpRecord): TopUpAccepted {
    return {
      paymentReference: record.paymentReference,
      billerTxId: record.billerTxId,
      status: 'accepted',
    };
  }

  private refusal(record: TopUpRecord): BadRequestException {
    return new BadRequestException({
      errorCode: record.reasonCode,
      message: 'Top-up refused by TopUpNet',
    });
  }
}
