import { HttpService } from '@nestjs/axios';
import { ErrorCode } from '../../../../shared/errors/error-code';
import { Money } from '../../../../shared/money/money';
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

function isSuccess(status: number): boolean {
  return status >= 200 && status < 300;
}

function isClientError(status: number): boolean {
  return status >= 400 && status < 500;
}

// AquaCo: SOAP-style XML over HTTP (docs/design/billers/aquaco.md).
export class AquaCoAdapter implements BillerAdapter {
  readonly billerCode: BillerCode = BILLER_CODE;

  constructor(private readonly http: HttpService) {}

  async inquiry(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    this.assertOwn(request.billerCode);
    const subscriberNo = this.requiredField(request.fields, 'subscriberNo');

    const result = await this.call('GetWaterBill', { SubscriberNo: subscriberNo });
    const body = this.bodyOf(result);

    if (readFaultCode(body) === NOT_FOUND_FAULT) {
      throw this.error(ErrorCode.BILL_NOT_FOUND, 'inquiry');
    }
    const invoice = body !== null && this.isSuccess(result) ? readInvoice(body) : null;
    const amountDue = invoice !== null ? this.moneyOf(invoice.dueAmount) : null;
    if (invoice === null || amountDue === null) {
      throw this.error(ErrorCode.BILLER_UNAVAILABLE, 'inquiry', this.causeOf(result));
    }
    return {
      billerCode: BILLER_CODE,
      billReference: invoice.invoiceCode,
      customerName: null,
      amountDue,
    };
  }

  async pay(request: BillerPayRequest): Promise<BillerPayOutcome> {
    this.assertOwn(request.billerCode);
    const subscriberNo = this.requiredField(request.fields, 'subscriberNo');
    const invoiceCode = this.requiredField(request.fields, 'billReference');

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
    this.assertOwn(request.billerCode);

    const result = await this.call('QueryWaterPayment', {
      PayLinkTxRef: request.paymentReference,
    });
    const body = this.bodyOf(result);
    const payment = body !== null && this.isSuccess(result) ? readQueryResult(body) : null;

    if (payment?.status === 'SETTLED' && payment.aquaTxId !== null) {
      return { status: 'CONFIRMED', billerTransactionId: payment.aquaTxId };
    }
    if (payment?.status === 'REFUSED') {
      return { status: 'REFUSED', reason: refusalReasonOf(payment.errorCode) };
    }
    if (payment?.status === NOT_FOUND_STATUS) {
      return { status: 'NOT_FOUND' };
    }
    throw this.error(ErrorCode.BILLER_UNAVAILABLE, 'queryStatus', this.causeOf(result));
  }

  async isAvailable(): Promise<boolean> {
    const result = await sendRequest(this.http, { method: 'GET', url: '/health' });
    return this.isSuccess(result);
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
      return result.failure === 'NOT_ACCEPTED' ? { status: 'UNAVAILABLE' } : { status: 'UNKNOWN' };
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

  private isSuccess(result: HttpResult): boolean {
    return result.kind === 'reply' && isSuccess(result.reply.status);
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

  private error(
    code: ErrorCode.BILL_NOT_FOUND | ErrorCode.BILLER_UNAVAILABLE,
    operation: BillerOperation,
    cause?: unknown,
  ): BillerError {
    return new BillerError(code, { billerCode: BILLER_CODE, operation, cause });
  }

  // A request for another biller, or without a field the biller needs, is a
  // programming error: a plain Error, thrown before anything is sent.
  private assertOwn(billerCode: BillerCode): void {
    if (billerCode !== BILLER_CODE) {
      throw new Error(`AquaCoAdapter cannot handle biller ${billerCode}`);
    }
  }

  private requiredField(fields: BillerFields, key: string): string {
    const value = fields[key];
    if (value === undefined || value.trim() === '') {
      throw new Error(`AquaCo requires fields.${key}`);
    }
    return value;
  }
}
