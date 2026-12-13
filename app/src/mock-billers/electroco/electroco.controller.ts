import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  UnprocessableEntityException,
} from '@nestjs/common';
import { BillerSwitches } from '../switches/biller-switches';
import { BILLER_SWITCHES } from '../tokens';
import { ElectroCoPayDto } from './electroco.dto';
import { ElectroCoPaymentRecord, ElectroCoStore } from './electroco.store';

const NO_OPEN_BILL_METER = '000000';
const DEFAULT_REFUSAL_CODE = 'EL_AMOUNT_MISMATCH';

// ElectroCo v1: synchronous REST / JSON (docs/design/billers/electroco-v1.md).
// Delay and DOWN are applied by FailureSwitchMiddleware before these methods run;
// ERROR mode is handled here because the refusal format belongs to ElectroCo.
@Controller('v1')
export class ElectroCoController {
  constructor(
    private readonly store: ElectroCoStore,
    @Inject(BILLER_SWITCHES) private readonly switches: BillerSwitches,
  ) {}

  @Get('bills/:meterNumber')
  inquiry(@Param('meterNumber') meterNumber: string): Record<string, string> {
    if (meterNumber === NO_OPEN_BILL_METER) {
      throw new NotFoundException({
        errorCode: 'EL_BILL_NOT_FOUND',
        message: 'Meter has no open bill',
      });
    }
    return {
      meterNumber,
      billReference: 'EL-BILL-202611-8812',
      amount: '350.00',
      currency: 'EGP',
      dueDate: '2026-11-30',
    };
  }

  @Post('payments')
  @HttpCode(200)
  pay(@Body() dto: ElectroCoPayDto): Record<string, string> {
    const existing = this.store.find(dto.paymentReference);
    if (existing) {
      return this.replay(existing);
    }

    const { mode, errorCode } = this.switches.snapshot();
    if (mode === 'ERROR') {
      const refused = this.store.refuse(dto, errorCode ?? DEFAULT_REFUSAL_CODE);
      throw this.refusal(refused);
    }
    return this.confirmation(this.store.confirm(dto));
  }

  @Get('payments/:paymentReference')
  status(@Param('paymentReference') paymentReference: string): Record<string, string> {
    const record = this.store.find(paymentReference);
    if (!record) {
      throw new NotFoundException({
        errorCode: 'EL_PAYMENT_NOT_FOUND',
        status: 'NOT_FOUND',
        message: 'Payment not found',
      });
    }
    if (record.status === 'REFUSED') {
      return {
        paymentReference: record.paymentReference,
        status: 'REFUSED',
        errorCode: record.errorCode as string,
        amount: record.amount,
        currency: record.currency,
      };
    }
    return this.confirmation(record);
  }

  // A repeated payment reference gets the first outcome again.
  private replay(record: ElectroCoPaymentRecord): Record<string, string> {
    if (record.status === 'REFUSED') {
      throw this.refusal(record);
    }
    return this.confirmation(record);
  }

  private confirmation(record: ElectroCoPaymentRecord): Record<string, string> {
    return {
      paymentReference: record.paymentReference,
      billerTxId: record.billerTxId as string,
      status: 'CONFIRMED',
      amount: record.amount,
      currency: record.currency,
      confirmedAtUtc: record.confirmedAtUtc as string,
    };
  }

  private refusal(record: ElectroCoPaymentRecord): UnprocessableEntityException {
    return new UnprocessableEntityException({
      errorCode: record.errorCode,
      message: 'Payment refused by ElectroCo',
    });
  }
}
