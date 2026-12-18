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
  payOutcomeForFailure,
  requiredField,
} from '../http/adapter-support';
import {
  ELECTROCO_SIGNATURE_HEADER,
  ELECTROCO_TIMESTAMP_HEADER,
  signElectroCoV2Request,
} from './electroco-signing';
import {
  moneyToPiasters,
  piastersToMoney,
  readV2Bill,
  readV2ErrorCode,
  readV2Payment,
  refusalReasonV2Of,
} from './electroco-v2.dto';

const BILLER_CODE: BillerCode = 'ELECTROCO';
const OK = 200;
const NOT_FOUND = 404;

export interface ElectroCoV2AdapterOptions {
  readonly signingKey: string;
}

// ElectroCo v2: REST/JSON with renamed fields, integer piasters, and HMAC-SHA256 request signing.
export class ElectroCoV2Adapter implements BillerAdapter {
  readonly billerCode: BillerCode = BILLER_CODE;

  constructor(
    private readonly http: HttpService,
    private readonly options: ElectroCoV2AdapterOptions,
  ) {}

  async inquiry(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    assertOwnBiller('ElectroCoV2Adapter', BILLER_CODE, request.billerCode);
    const meterNumber = requiredField('ElectroCo', request.fields, 'meterNumber');
    const url = `/v2/accounts/${encodeURIComponent(meterNumber)}/invoice`;

    const result = await sendRequest(this.http, { method: 'GET', url });

    if (result.kind === 'reply' && result.reply.status === NOT_FOUND) {
      throw billerError(ErrorCode.BILL_NOT_FOUND, BILLER_CODE, 'inquiry');
    }
    const bill =
      result.kind === 'reply' && result.reply.status === OK
        ? readV2Bill(result.reply.data)
        : null;
    const amountDue = bill !== null ? piastersToMoney(bill.amountPiasters) : null;
    if (bill === null || amountDue === null) {
      throw billerError(ErrorCode.BILLER_UNAVAILABLE, BILLER_CODE, 'inquiry', result);
    }
    return {
      billerCode: BILLER_CODE,
      billReference: bill.invoiceId,
      customerName: null,
      amountDue,
    };
  }

  async pay(request: BillerPayRequest): Promise<BillerPayOutcome> {
    assertOwnBiller('ElectroCoV2Adapter', BILLER_CODE, request.billerCode);
    const meterAccount = requiredField('ElectroCo', request.fields, 'meterNumber');
    const invoiceId = requiredField('ElectroCo', request.fields, 'billReference');
    const url = '/v2/settlements';
    const body = {
      clientTxRef: request.paymentReference,
      requestId: request.idempotencyKey,
      meterAccount,
      invoiceId,
      amountPiasters: moneyToPiasters(request.amount),
      currencyCode: 'EGP',
    };
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signElectroCoV2Request(
      this.options.signingKey,
      'POST',
      url,
      timestamp,
      body,
    );

    const result = await sendRequest(this.http, {
      method: 'POST',
      url,
      headers: {
        'Idempotency-Key': request.idempotencyKey,
        [ELECTROCO_TIMESTAMP_HEADER]: timestamp,
        [ELECTROCO_SIGNATURE_HEADER]: signature,
      },
      data: body,
    });
    return this.payOutcomeOf(result);
  }

  async queryStatus(request: BillerStatusRequest): Promise<BillerStatusResult> {
    assertOwnBiller('ElectroCoV2Adapter', BILLER_CODE, request.billerCode);
    const url = `/v2/settlements/${encodeURIComponent(request.paymentReference)}`;
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signElectroCoV2Request(
      this.options.signingKey,
      'GET',
      url,
      timestamp,
    );

    const result = await sendRequest(this.http, {
      method: 'GET',
      url,
      headers: {
        [ELECTROCO_TIMESTAMP_HEADER]: timestamp,
        [ELECTROCO_SIGNATURE_HEADER]: signature,
      },
    });

    if (result.kind === 'reply' && result.reply.status === NOT_FOUND) {
      return { status: 'NOT_FOUND' };
    }
    const payment =
      result.kind === 'reply' && result.reply.status === OK
        ? readV2Payment(result.reply.data)
        : null;
    if (payment?.txState === 'SETTLED' && payment.providerTxId !== null) {
      return { status: 'CONFIRMED', billerTransactionId: payment.providerTxId };
    }
    if (payment?.txState === 'DECLINED') {
      return { status: 'REFUSED', reason: refusalReasonV2Of(payment.code) };
    }
    throw billerError(ErrorCode.BILLER_UNAVAILABLE, BILLER_CODE, 'queryStatus', result);
  }

  async isAvailable(): Promise<boolean> {
    const result = await sendRequest(this.http, { method: 'GET', url: '/health' });
    return result.kind === 'reply' && result.reply.status === OK;
  }

  private payOutcomeOf(result: HttpResult): BillerPayOutcome {
    if (result.kind === 'failure') {
      return payOutcomeForFailure(result.failure);
    }
    const { status, data } = result.reply;
    if (status === OK) {
      const payment = readV2Payment(data);
      if (payment?.txState === 'SETTLED' && payment.providerTxId !== null) {
        return { status: 'CONFIRMED', billerTransactionId: payment.providerTxId };
      }
      return { status: 'UNKNOWN' };
    }
    if (isClientError(status)) {
      return { status: 'REFUSED', reason: refusalReasonV2Of(readV2ErrorCode(data)) };
    }
    return { status: 'UNKNOWN' };
  }
}
