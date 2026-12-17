import { HttpService } from '@nestjs/axios';
import { ErrorCode } from '../../../../shared/errors/error-code';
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
  parseMoney,
  payOutcomeForFailure,
  requiredField,
} from '../http/adapter-support';
import { readBill, readErrorCode, readPayment, refusalReasonOf } from './electroco.dto';

const BILLER_CODE: BillerCode = 'ELECTROCO';
const OK = 200;
const NOT_FOUND = 404;

// ElectroCo v1: synchronous REST / JSON (docs/design/billers/electroco-v1.md).
export class ElectroCoAdapter implements BillerAdapter {
  readonly billerCode: BillerCode = BILLER_CODE;

  constructor(private readonly http: HttpService) {}

  async inquiry(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    assertOwnBiller('ElectroCoAdapter', BILLER_CODE, request.billerCode);
    const meterNumber = requiredField('ElectroCo', request.fields, 'meterNumber');

    const result = await sendRequest(this.http, {
      method: 'GET',
      url: `/v1/bills/${encodeURIComponent(meterNumber)}`,
    });

    if (result.kind === 'reply' && result.reply.status === NOT_FOUND) {
      throw billerError(ErrorCode.BILL_NOT_FOUND, BILLER_CODE, 'inquiry');
    }
    const bill = result.kind === 'reply' && result.reply.status === OK
      ? readBill(result.reply.data)
      : null;
    const amountDue = bill !== null ? parseMoney(bill.amount) : null;
    if (bill === null || amountDue === null) {
      throw billerError(ErrorCode.BILLER_UNAVAILABLE, BILLER_CODE, 'inquiry', result);
    }
    return {
      billerCode: BILLER_CODE,
      billReference: bill.billReference,
      customerName: null,
      amountDue,
    };
  }

  async pay(request: BillerPayRequest): Promise<BillerPayOutcome> {
    assertOwnBiller('ElectroCoAdapter', BILLER_CODE, request.billerCode);
    const meterNumber = requiredField('ElectroCo', request.fields, 'meterNumber');
    const billReference = requiredField('ElectroCo', request.fields, 'billReference');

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
    assertOwnBiller('ElectroCoAdapter', BILLER_CODE, request.billerCode);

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
    throw billerError(ErrorCode.BILLER_UNAVAILABLE, BILLER_CODE, 'queryStatus', result);
  }

  async isAvailable(): Promise<boolean> {
    const result = await sendRequest(this.http, { method: 'GET', url: '/health' });
    return result.kind === 'reply' && result.reply.status === OK;
  }

  // Never throws for a biller result: an unreadable answer after sending is UNKNOWN.
  private payOutcomeOf(result: HttpResult): BillerPayOutcome {
    if (result.kind === 'failure') {
      return payOutcomeForFailure(result.failure);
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





}
