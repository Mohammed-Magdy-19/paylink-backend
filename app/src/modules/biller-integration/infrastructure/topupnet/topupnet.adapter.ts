import { HttpService } from '@nestjs/axios';
import { ErrorCode } from '../../../../shared/errors/error-code';
import { BillerError } from '../../domain/biller-error';
import {
  BillerCode,
  BillerInquiryRequest,
  BillerInquiryResult,
  BillerPayOutcome,
  BillerPayRequest,
  BillerStatusRequest,
  BillerStatusResult,
} from '../../domain/biller.model';
import { BillerAdapter } from '../../ports/biller-adapter.port';
import { HttpResult, sendRequest } from '../http/biller-http';
import {
  assertOwnBiller,
  billerError,
  isClientError,
  isSuccess,
  isSuccessReply,
  payOutcomeForFailure,
  requiredField,
} from '../http/adapter-support';
import { readRefusalCode, readTopUp, refusalReasonOf } from './topupnet.dto';

const BILLER_CODE: BillerCode = 'TOPUPNET';
const NOT_FOUND = 404;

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
    assertOwnBiller('TopUpNetAdapter', BILLER_CODE, request.billerCode);
    return Promise.reject(
      new BillerError(ErrorCode.NO_LIVE_INQUIRY, {
        billerCode: BILLER_CODE,
        operation: 'inquiry',
      }),
    );
  }

  async pay(request: BillerPayRequest): Promise<BillerPayOutcome> {
    assertOwnBiller('TopUpNetAdapter', BILLER_CODE, request.billerCode);
    const phoneNumber = requiredField('TopUpNet', request.fields, 'phoneNumber');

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
    assertOwnBiller('TopUpNetAdapter', BILLER_CODE, request.billerCode);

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
    throw billerError(ErrorCode.BILLER_UNAVAILABLE, BILLER_CODE, 'queryStatus', result);
  }

  async isAvailable(): Promise<boolean> {
    const result = await sendRequest(this.http, { method: 'GET', url: '/health' });
    return isSuccessReply(result);
  }

  // Never throws for a biller result: an unreadable answer after sending is UNKNOWN.
  private payOutcomeOf(result: HttpResult): BillerPayOutcome {
    if (result.kind === 'failure') {
      return payOutcomeForFailure(result.failure);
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



}
