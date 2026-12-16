import { HttpService } from '@nestjs/axios';
import { ErrorCode } from '../../../../shared/errors/error-code';
import { BillerError, BillerOperation } from '../../domain/biller-error';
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
import { readRefusalCode, readTopUp, refusalReasonOf } from './topupnet.dto';

const BILLER_CODE: BillerCode = 'TOPUPNET';
const NOT_FOUND = 404;

function isSuccess(status: number): boolean {
  return status >= 200 && status < 300;
}

function isClientError(status: number): boolean {
  return status >= 400 && status < 500;
}

export interface TopUpNetAdapterOptions {
  // Where TopUpNet sends its result later (handled by C5, not by this adapter).
  readonly callbackUrl: string;
}

// TopUpNet: asynchronous REST / JSON with a callback (docs/design/billers/topupnet.md).
// pay is answered "accepted" within the timeout; the result follows later, so
// the payment stays SentToBiller until the callback or a status query (Q48).
export class TopUpNetAdapter implements BillerAdapter {
  readonly billerCode: BillerCode = BILLER_CODE;

  constructor(
    private readonly http: HttpService,
    private readonly options: TopUpNetAdapterOptions,
  ) {}

  // TopUpNet has no bill: the customer gives a phone number and an amount.
  inquiry(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    this.assertOwn(request.billerCode);
    return Promise.reject(
      new BillerError(ErrorCode.NO_LIVE_INQUIRY, {
        billerCode: BILLER_CODE,
        operation: 'inquiry',
      }),
    );
  }

  async pay(request: BillerPayRequest): Promise<BillerPayOutcome> {
    this.assertOwn(request.billerCode);
    const phoneNumber = this.requiredField(request.fields, 'phoneNumber');

    const result = await sendRequest(this.http, {
      method: 'POST',
      url: '/v1/topups',
      headers: { 'Idempotency-Key': request.idempotencyKey },
      data: {
        paymentReference: request.paymentReference,
        idempotencyKey: request.idempotencyKey,
        phoneNumber,
        amount: request.amount.toString(),
        currency: 'EGP',
        callbackUrl: this.options.callbackUrl,
      },
    });
    return this.payOutcomeOf(result);
  }

  async queryStatus(request: BillerStatusRequest): Promise<BillerStatusResult> {
    this.assertOwn(request.billerCode);

    const result = await sendRequest(this.http, {
      method: 'GET',
      url: `/v1/topups/${encodeURIComponent(request.paymentReference)}`,
    });

    if (result.kind === 'reply' && result.reply.status === NOT_FOUND) {
      return { status: 'NOT_FOUND' };
    }
    const topUp =
      result.kind === 'reply' && isSuccess(result.reply.status)
        ? readTopUp(result.reply.data)
        : null;
    if (topUp?.status === 'accepted') {
      return { status: 'PENDING' };
    }
    if (topUp?.status === 'success' && topUp.billerTxId !== null) {
      return { status: 'CONFIRMED', billerTransactionId: topUp.billerTxId };
    }
    if (topUp?.status === 'failed') {
      return { status: 'REFUSED', reason: refusalReasonOf(topUp.reasonCode) };
    }
    throw this.unavailable('queryStatus', result);
  }

  async isAvailable(): Promise<boolean> {
    const result = await sendRequest(this.http, { method: 'GET', url: '/health' });
    return result.kind === 'reply' && isSuccess(result.reply.status);
  }

  // Never throws for a biller result: an unreadable answer after sending is UNKNOWN.
  private payOutcomeOf(result: HttpResult): BillerPayOutcome {
    if (result.kind === 'failure') {
      return result.failure === 'NOT_ACCEPTED' ? { status: 'UNAVAILABLE' } : { status: 'UNKNOWN' };
    }
    const { status, data } = result.reply;
    if (isSuccess(status)) {
      const topUp = readTopUp(data);
      if (topUp?.status === 'accepted' && topUp.billerTxId !== null) {
        return { status: 'ACCEPTED', billerTransactionId: topUp.billerTxId };
      }
      return { status: 'UNKNOWN' };
    }
    if (isClientError(status)) {
      return { status: 'REFUSED', reason: refusalReasonOf(readRefusalCode(data)) };
    }
    return { status: 'UNKNOWN' };
  }

  private unavailable(operation: BillerOperation, result: HttpResult): BillerError {
    const cause = result.kind === 'failure' ? result.cause : result.reply.status;
    return new BillerError(ErrorCode.BILLER_UNAVAILABLE, {
      billerCode: BILLER_CODE,
      operation,
      cause,
    });
  }

  // A request for another biller, or without a field the biller needs, is a
  // programming error: a plain Error, thrown before anything is sent.
  private assertOwn(billerCode: BillerCode): void {
    if (billerCode !== BILLER_CODE) {
      throw new Error(`TopUpNetAdapter cannot handle biller ${billerCode}`);
    }
  }

  private requiredField(fields: BillerFields, key: string): string {
    const value = fields[key];
    if (value === undefined || value.trim() === '') {
      throw new Error(`TopUpNet requires fields.${key}`);
    }
    return value;
  }
}
