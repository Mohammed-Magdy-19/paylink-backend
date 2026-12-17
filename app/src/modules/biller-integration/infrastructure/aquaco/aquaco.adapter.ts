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
  isSuccessReply,
  parseMoney,
  payOutcomeForFailure,
  requiredField,
} from '../http/adapter-support';
import {
  readFaultCode,
  readInvoice,
  readPayResult,
  readQueryResult,
  refusalReasonOf,
} from './aquaco.dto';
import { buildSoapRequest, readSoapBody } from './soap';

const BILLER_CODE: BillerCode = 'AQUACO';
const SOAP_PATH = '/soap/water';
const NOT_FOUND_FAULT = 'AQ-404';
const NOT_FOUND_STATUS = 'AQ-TX-NOT-FOUND';
const SERVER_ERROR = 500;

// AquaCo: SOAP-style XML over HTTP (docs/design/billers/aquaco.md).
export class AquaCoAdapter implements BillerAdapter {
  readonly billerCode: BillerCode = BILLER_CODE;

  constructor(private readonly http: HttpService) {}

  async inquiry(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    assertOwnBiller('AquaCoAdapter', BILLER_CODE, request.billerCode);
    const subscriberNo = requiredField('AquaCo', request.fields, 'subscriberNo');

    const result = await this.call('GetWaterBill', { SubscriberNo: subscriberNo });
    const body = this.bodyOf(result);

    if (readFaultCode(body) === NOT_FOUND_FAULT) {
      throw billerError(ErrorCode.BILL_NOT_FOUND, BILLER_CODE, 'inquiry');
    }
    const invoice = body !== null && isSuccessReply(result) ? readInvoice(body) : null;
    const amountDue = invoice !== null ? parseMoney(invoice.dueAmount) : null;
    if (invoice === null || amountDue === null) {
      throw billerError(ErrorCode.BILLER_UNAVAILABLE, BILLER_CODE, 'inquiry', result);
    }
    return {
      billerCode: BILLER_CODE,
      billReference: invoice.invoiceCode,
      customerName: null,
      amountDue,
    };
  }

  async pay(request: BillerPayRequest): Promise<BillerPayOutcome> {
    assertOwnBiller('AquaCoAdapter', BILLER_CODE, request.billerCode);
    const subscriberNo = requiredField('AquaCo', request.fields, 'subscriberNo');
    const invoiceCode = requiredField('AquaCo', request.fields, 'billReference');

    const result = await this.call('PayWaterBill', {
      PayLinkTxRef: request.paymentReference,
      IdempotencyToken: request.idempotencyKey,
      SubscriberNo: subscriberNo,
      InvoiceCode: invoiceCode,
      PaidAmount: request.amount.toString(),
      CurrencyCode: 'EGP',
    });
    return this.payOutcomeOf(result);
  }

  async queryStatus(request: BillerStatusRequest): Promise<BillerStatusResult> {
    assertOwnBiller('AquaCoAdapter', BILLER_CODE, request.billerCode);

    const result = await this.call('QueryWaterPayment', {
      PayLinkTxRef: request.paymentReference,
    });
    const body = this.bodyOf(result);
    const payment = body !== null && isSuccessReply(result) ? readQueryResult(body) : null;

    if (payment?.status === 'SETTLED' && payment.aquaTxId !== null) {
      return { status: 'CONFIRMED', billerTransactionId: payment.aquaTxId };
    }
    if (payment?.status === 'REFUSED') {
      return { status: 'REFUSED', reason: refusalReasonOf(payment.errorCode) };
    }
    if (payment?.status === NOT_FOUND_STATUS) {
      return { status: 'NOT_FOUND' };
    }
    throw billerError(ErrorCode.BILLER_UNAVAILABLE, BILLER_CODE, 'queryStatus', result);
  }

  async isAvailable(): Promise<boolean> {
    const result = await sendRequest(this.http, { method: 'GET', url: '/health' });
    return isSuccessReply(result);
  }

  private call(operation: string, fields: Record<string, string>): Promise<HttpResult> {
    return sendRequest(this.http, {
      method: 'POST',
      url: SOAP_PATH,
      headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `"${operation}"` },
      data: buildSoapRequest(operation, fields),
      // Keep the reply as text: it is XML, and the adapter parses it itself.
      responseType: 'text',
      transformResponse: (data: unknown) => data,
    });
  }

  // Never throws for a biller result: an unreadable answer after sending is UNKNOWN.
  private payOutcomeOf(result: HttpResult): BillerPayOutcome {
    if (result.kind === 'failure') {
      return payOutcomeForFailure(result.failure);
    }
    const { status } = result.reply;
    const body = this.bodyOf(result);
    if (isSuccess(status)) {
      const payment = body !== null ? readPayResult(body) : null;
      if (payment?.status === 'SETTLED' && payment.aquaTxId !== null) {
        return { status: 'CONFIRMED', billerTransactionId: payment.aquaTxId };
      }
      return { status: 'UNKNOWN' };
    }
    const faultCode = readFaultCode(body);
    if (isClientError(status)) {
      return { status: 'REFUSED', reason: refusalReasonOf(faultCode) };
    }
    if (status === SERVER_ERROR && faultCode !== null) {
      return { status: 'REFUSED', reason: refusalReasonOf(faultCode) };
    }
    return { status: 'UNKNOWN' };
  }

  private bodyOf(result: HttpResult): Record<string, unknown> | null {
    return result.kind === 'reply' ? readSoapBody(result.reply.data) : null;
  }






}
