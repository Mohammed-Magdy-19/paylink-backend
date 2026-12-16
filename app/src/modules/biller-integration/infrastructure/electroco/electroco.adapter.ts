import { HttpService } from '@nestjs/axios';
import { Money } from '../../../../shared/money/money';
import { BillerError, BillerOperation } from '../../domain/biller-error';
import { ErrorCode } from '../../../../shared/errors/error-code';
import {
  BillerCode,
  BillerFields,
  BillerInquiryRequest,
  BillerInquiryResult,
  BillerPayOutcome,
  BillerPayRequest,
  BillerStatusRequest,
  BillerStatusResult,
} from '../../domain/biller.model';
import { BillerAdapter } from '../../ports/biller-adapter.port';
import { HttpResult, sendRequest } from '../http/biller-http';
import { readBill, readErrorCode, readPayment, refusalReasonOf } from './electroco.dto';

const BILLER_CODE: BillerCode = 'ELECTROCO';
const OK = 200;
const NOT_FOUND = 404;

function isClientError(status: number): boolean {
  return status >= 400 && status < 500;
}

// ElectroCo v1: synchronous REST / JSON (docs/design/billers/electroco-v1.md).
export class ElectroCoAdapter implements BillerAdapter {
  readonly billerCode: BillerCode = BILLER_CODE;

  constructor(private readonly http: HttpService) {}

  async inquiry(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    this.assertOwn(request.billerCode);
    const meterNumber = this.requiredField(request.fields, 'meterNumber');

    const result = await sendRequest(this.http, {
      method: 'GET',
      url: `/v1/bills/${encodeURIComponent(meterNumber)}`,
    });

    if (result.kind === 'reply' && result.reply.status === NOT_FOUND) {
      throw this.error(ErrorCode.BILL_NOT_FOUND, 'inquiry');
    }
    const bill = result.kind === 'reply' && result.reply.status === OK
      ? readBill(result.reply.data)
      : null;
    const amountDue = bill !== null ? this.moneyOf(bill.amount) : null;
    if (bill === null || amountDue === null) {
      throw this.error(ErrorCode.BILLER_UNAVAILABLE, 'inquiry', this.causeOf(result));
    }
    return {
      billerCode: BILLER_CODE,
      billReference: bill.billReference,
      customerName: null,
      amountDue,
    };
  }

  async pay(request: BillerPayRequest): Promise<BillerPayOutcome> {
    this.assertOwn(request.billerCode);
    const meterNumber = this.requiredField(request.fields, 'meterNumber');
    const billReference = this.requiredField(request.fields, 'billReference');

    const result = await sendRequest(this.http, {
      method: 'POST',
      url: '/v1/payments',
      headers: { 'Idempotency-Key': request.idempotencyKey },
      data: {
        paymentReference: request.paymentReference,
        idempotencyKey: request.idempotencyKey,
        meterNumber,
        billReference,
        amount: request.amount.toString(),
        currency: 'EGP',
      },
    });
    return this.payOutcomeOf(result);
  }

  async queryStatus(request: BillerStatusRequest): Promise<BillerStatusResult> {
    this.assertOwn(request.billerCode);

    const result = await sendRequest(this.http, {
      method: 'GET',
      url: `/v1/payments/${encodeURIComponent(request.paymentReference)}`,
    });

    if (result.kind === 'reply' && result.reply.status === NOT_FOUND) {
      return { status: 'NOT_FOUND' };
    }
    const payment = result.kind === 'reply' && result.reply.status === OK
      ? readPayment(result.reply.data)
      : null;
    if (payment?.status === 'CONFIRMED' && payment.billerTxId !== null) {
      return { status: 'CONFIRMED', billerTransactionId: payment.billerTxId };
    }
    if (payment?.status === 'REFUSED') {
      return { status: 'REFUSED', reason: refusalReasonOf(payment.errorCode) };
    }
    throw this.error(ErrorCode.BILLER_UNAVAILABLE, 'queryStatus', this.causeOf(result));
  }

  async isAvailable(): Promise<boolean> {
    const result = await sendRequest(this.http, { method: 'GET', url: '/health' });
    return result.kind === 'reply' && result.reply.status === OK;
  }

  // Never throws for a biller result: an unreadable answer after sending is UNKNOWN.
  private payOutcomeOf(result: HttpResult): BillerPayOutcome {
    if (result.kind === 'failure') {
      return result.failure === 'NOT_ACCEPTED' ? { status: 'UNAVAILABLE' } : { status: 'UNKNOWN' };
    }
    const { status, data } = result.reply;
    if (status === OK) {
      const payment = readPayment(data);
      if (payment?.status === 'CONFIRMED' && payment.billerTxId !== null) {
        return { status: 'CONFIRMED', billerTransactionId: payment.billerTxId };
      }
      return { status: 'UNKNOWN' };
    }
    if (isClientError(status)) {
      return { status: 'REFUSED', reason: refusalReasonOf(readErrorCode(data)) };
    }
    return { status: 'UNKNOWN' };
  }

  private moneyOf(text: string): Money | null {
    try {
      return Money.fromString(text);
    } catch {
      return null;
    }
  }

  private causeOf(result: HttpResult): unknown {
    return result.kind === 'failure' ? result.cause : result.reply.status;
  }

  private error(code: ErrorCode.BILL_NOT_FOUND | ErrorCode.BILLER_UNAVAILABLE, operation: BillerOperation, cause?: unknown): BillerError {
    return new BillerError(code, { billerCode: BILLER_CODE, operation, cause });
  }

  // A request for another biller, or without a field the biller needs, is a
  // programming error: a plain Error, thrown before anything is sent.
  private assertOwn(billerCode: BillerCode): void {
    if (billerCode !== BILLER_CODE) {
      throw new Error(`ElectroCoAdapter cannot handle biller ${billerCode}`);
    }
  }

  private requiredField(fields: BillerFields, key: string): string {
    const value = fields[key];
    if (value === undefined || value.trim() === '') {
      throw new Error(`ElectroCo requires fields.${key}`);
    }
    return value;
  }
}
