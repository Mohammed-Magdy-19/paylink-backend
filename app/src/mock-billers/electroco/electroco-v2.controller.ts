import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { BillerSwitches } from '../switches/biller-switches';
import { BILLER_SWITCHES } from '../tokens';
import { ElectroCoV2PayDto } from './electroco-v2.dto';
import { ElectroCoStore } from './electroco.store';

const NO_OPEN_BILL_METER = '000000';
const DEFAULT_REFUSAL_CODE = 'EL_AMOUNT_MISMATCH';
const DEFAULT_DEV_SIGNING_KEY = 'electroco-v2-dev-signing-key';

interface ElectroCoV2Invoice {
  meterAccount: string;
  invoiceId: string;
  amountPiasters: number;
  currencyCode: string;
  dueDateUtc: string;
}

interface ElectroCoV2Settled {
  txState: 'SETTLED';
  clientTxRef: string;
  amountPiasters: number;
  currencyCode: string;
  providerTxId: string;
  settledAtUtc: string;
}

function piastersFromMoneyString(amount: string): number {
  return Number(amount.replace('.', ''));
}

function moneyStringFromPiasters(piasters: number): string {
  const whole = Math.floor(piasters / 100);
  const fraction = String(piasters % 100).padStart(2, '0');
  return `${whole}.${fraction}`;
}

function verifySignature(
  method: string,
  path: string,
  timestamp: string | undefined,
  signature: string | undefined,
  body?: unknown,
): boolean {
  if (!timestamp || !signature) {
    return false;
  }
  const key = process.env.MOCK_ELECTROCO_SIGNING_KEY ?? DEFAULT_DEV_SIGNING_KEY;
  const payload = body === undefined ? '' : JSON.stringify(body);
  const expected = createHmac('sha256', key)
    .update(`${method}:${path}:${timestamp}:${payload}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(signature, 'utf8');
  return expectedBuf.length === actualBuf.length && timingSafeEqual(expectedBuf, actualBuf);
}

@Controller('v2')
export class ElectroCoV2Controller {
  constructor(
    private readonly store: ElectroCoStore,
    @Inject(BILLER_SWITCHES) private readonly switches: BillerSwitches,
  ) {}

  @Get('accounts/:meterNumber/invoice')
  inquiry(@Param('meterNumber') meterNumber: string): ElectroCoV2Invoice {
    if (meterNumber === NO_OPEN_BILL_METER) {
      throw new NotFoundException({
        code: 'EL_BILL_NOT_FOUND',
        detail: 'Meter has no open bill',
      });
    }
    return {
      meterAccount: meterNumber,
      invoiceId: 'EL-INV-202611-8812',
      amountPiasters: 35000,
      currencyCode: 'EGP',
      dueDateUtc: '2026-11-30',
    };
  }

  @Post('settlements')
  @HttpCode(200)
  pay(
    @Body() dto: ElectroCoV2PayDto,
    @Headers('x-electroco-timestamp') timestamp?: string,
    @Headers('x-electroco-signature') signature?: string,
  ): ElectroCoV2Settled {
    if (!verifySignature('POST', '/v2/settlements', timestamp, signature, dto)) {
      throw new UnauthorizedException({
        code: 'EL_INVALID_SIGNATURE',
        detail: 'Invalid request signature',
      });
    }

    const existing = this.store.find(dto.clientTxRef);
    if (existing) {
      if (existing.status === 'REFUSED') {
        throw this.refusal(existing.errorCode);
      }
      return {
        txState: 'SETTLED',
        clientTxRef: existing.paymentReference,
        amountPiasters: piastersFromMoneyString(existing.amount),
        currencyCode: existing.currency,
        providerTxId: existing.billerTxId,
        settledAtUtc: existing.confirmedAtUtc,
      };
    }

    const v1Shape = {
      paymentReference: dto.clientTxRef,
      idempotencyKey: dto.requestId,
      meterNumber: dto.meterAccount,
      billReference: dto.invoiceId,
      amount: moneyStringFromPiasters(dto.amountPiasters),
      currency: dto.currencyCode,
    };

    if (this.switches.snapshot().mode === 'ERROR') {
      const code = this.switches.refusalCode(DEFAULT_REFUSAL_CODE);
      this.store.refuse(v1Shape, code);
      throw this.refusal(code);
    }

    const confirmed = this.store.confirm(v1Shape);
    return {
      txState: 'SETTLED',
      clientTxRef: confirmed.paymentReference,
      amountPiasters: dto.amountPiasters,
      currencyCode: confirmed.currency,
      providerTxId: confirmed.billerTxId,
      settledAtUtc: confirmed.confirmedAtUtc,
    };
  }

  @Get('settlements/:clientTxRef')
  status(
    @Param('clientTxRef') clientTxRef: string,
    @Headers('x-electroco-timestamp') timestamp?: string,
    @Headers('x-electroco-signature') signature?: string,
  ): ElectroCoV2Settled | { txState: 'DECLINED'; clientTxRef: string; code: string } {
    const path = `/v2/settlements/${encodeURIComponent(clientTxRef)}`;
    if (!verifySignature('GET', path, timestamp, signature)) {
      throw new UnauthorizedException({
        code: 'EL_INVALID_SIGNATURE',
        detail: 'Invalid request signature',
      });
    }

    const record = this.store.find(clientTxRef);
    if (!record) {
      throw new NotFoundException({
        code: 'EL_PAYMENT_NOT_FOUND',
        txState: 'NOT_FOUND',
        detail: 'Payment not found',
      });
    }
    if (record.status === 'REFUSED') {
      return {
        txState: 'DECLINED',
        clientTxRef: record.paymentReference,
        code: record.errorCode,
      };
    }
    return {
      txState: 'SETTLED',
      clientTxRef: record.paymentReference,
      amountPiasters: piastersFromMoneyString(record.amount),
      currencyCode: record.currency,
      providerTxId: record.billerTxId,
      settledAtUtc: record.confirmedAtUtc,
    };
  }

  private refusal(code: string): UnprocessableEntityException {
    return new UnprocessableEntityException({
      code,
      detail: 'Payment refused by ElectroCo',
    });
  }
}
