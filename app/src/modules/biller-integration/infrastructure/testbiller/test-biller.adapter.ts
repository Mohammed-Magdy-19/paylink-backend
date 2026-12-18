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
  isSuccess,
  parseMoney,
  payOutcomeForFailure,
  requiredField,
} from '../http/adapter-support';
import {
  readBill,
  readErrorCode,
  readPayment,
  refusalReasonOf,
  TestBillerPaymentDto,
} from './test-biller.dto';

const BILLER_CODE: BillerCode = 'TESTBILLER';
const NOT_FOUND = 404;

// A confirmed TestBiller payment always carries its transaction id; both
// pay and queryStatus read that rule from here.
function confirmedOutcomeOf(
  payment: TestBillerPaymentDto | null,
): { status: 'CONFIRMED'; billerTransactionId: string } | null {
  return payment?.status === 'CONFIRMED' && payment.billerTransactionId !== null
    ? { status: 'CONFIRMED', billerTransactionId: payment.billerTransactionId }
    : null;
}

// Test biller used to prove US-29 / Hard Case 8: a new biller is one adapter
// under Biller Integration plus its configuration. It speaks a small
// synchronous REST/JSON protocol and maps every wire value to the canonical
// model, so no other module needs to know it exists.
export class TestBillerAdapter implements BillerAdapter {
  readonly billerCode: BillerCode = BILLER_CODE;

  constructor(private readonly http: HttpService) {}

  async inquiry(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    assertOwnBiller('TestBillerAdapter', BILLER_CODE, request.billerCode);
    const accountNumber = requiredField('TestBiller', request.fields, 'accountNumber');

    const result = await sendRequest(this.http, {
      method: 'GET',
      url: `/v1/bills/${encodeURIComponent(accountNumber)}`,
    });

    if (result.kind === 'reply' && result.reply.status === NOT_FOUND) {
      throw billerError(ErrorCode.BILL_NOT_FOUND, BILLER_CODE, 'inquiry');
    }
    const bill =
      result.kind === 'reply' && isSuccess(result.reply.status)
        ? readBill(result.reply.data)
        : null;
    const amountDue = bill !== null ? parseMoney(bill.amountDue) : null;
    if (bill === null || amountDue === null) {
      throw billerError(
        ErrorCode.BILLER_UNAVAILABLE,
        BILLER_CODE,
        'inquiry',
        result,
      );
    }
    return {
      billerCode: BILLER_CODE,
      billReference: bill.billReference,
      customerName: bill.customerName,
      amountDue,
    };
  }

  async pay(request: BillerPayRequest): Promise<BillerPayOutcome> {
    assertOwnBiller('TestBillerAdapter', BILLER_CODE, request.billerCode);
    const accountNumber = requiredField('TestBiller', request.fields, 'accountNumber');
    const billReference = requiredField('TestBiller', request.fields, 'billReference');

    const result = await sendRequest(this.http, {
      method: 'POST',
      url: '/v1/payments',
      headers: { 'Idempotency-Key': request.idempotencyKey },
      data: {
        paymentReference: request.paymentReference,
        idempotencyKey: request.idempotencyKey,
        accountNumber,
        billReference,
        amount: request.amount.toString(),
        currency: 'EGP',
      },
    });
    return this.payOutcomeOf(result);
  }

  async queryStatus(request: BillerStatusRequest): Promise<BillerStatusResult> {
    assertOwnBiller('TestBillerAdapter', BILLER_CODE, request.billerCode);

    const result = await sendRequest(this.http, {
      method: 'GET',
      url: `/v1/payments/${encodeURIComponent(request.paymentReference)}`,
    });

    if (result.kind === 'reply' && result.reply.status === NOT_FOUND) {
      return { status: 'NOT_FOUND' };
    }
    const payment =
      result.kind === 'reply' && isSuccess(result.reply.status)
        ? readPayment(result.reply.data)
        : null;
    const confirmed = confirmedOutcomeOf(payment);
    if (confirmed !== null) {
      return confirmed;
    }
    if (payment?.status === 'REFUSED') {
      return { status: 'REFUSED', reason: refusalReasonOf(payment.errorCode) };
    }
    if (payment?.status === 'PENDING') {
      return { status: 'PENDING' };
    }
    if (payment?.status === 'NOT_FOUND') {
      return { status: 'NOT_FOUND' };
    }
    throw billerError(
      ErrorCode.BILLER_UNAVAILABLE,
      BILLER_CODE,
      'queryStatus',
      result,
    );
  }

  async isAvailable(): Promise<boolean> {
    const result = await sendRequest(this.http, {
      method: 'GET',
      url: '/health',
    });
    return result.kind === 'reply' && isSuccess(result.reply.status);
  }

  // Never throws for a biller result: an unreadable answer after sending is UNKNOWN.
  private payOutcomeOf(result: HttpResult): BillerPayOutcome {
    if (result.kind === 'failure') {
      return payOutcomeForFailure(result.failure);
    }
    const { status, data } = result.reply;
    if (isSuccess(status)) {
      return confirmedOutcomeOf(readPayment(data)) ?? { status: 'UNKNOWN' };
    }
    if (isClientError(status)) {
      return { status: 'REFUSED', reason: refusalReasonOf(readErrorCode(data)) };
    }
    return { status: 'UNKNOWN' };
  }
}
