import { Body, Controller, HttpCode, Inject, Post, Res } from '@nestjs/common';
import { ClassConstructor, plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import Decimal from 'decimal.js';
import type { Response } from 'express';
import { BillerSwitches } from '../switches/biller-switches';
import { BILLER_SWITCHES } from '../tokens';
import { flattenErrors } from '../validation/flatten-errors';
import {
  GetWaterBillRequestDto,
  PayWaterBillRequestDto,
  QueryWaterPaymentRequestDto,
} from './aquaco.dto';
import { AquaCoPaymentRecord, AquaCoStore } from './aquaco.store';
import { parseSoapRequest, soapFault, soapResponse } from './soap';

const NO_SUBSCRIBER = '000000';
const INVOICE = {
  InvoiceCode: 'AQ-INV-99210',
  DueAmount: '120.00',
  CurrencyCode: 'EGP',
  DueDate: '2026-11-30',
};
const DEFAULT_REFUSAL_CODE = 'AQ-REFUSED';

interface SoapReply {
  status: number;
  xml: string;
}

type Validated<T> = { dto: T } | { invalid: string[] };

function validateFields<T extends object>(
  dtoClass: ClassConstructor<T>,
  fields: Record<string, unknown>,
): Validated<T> {
  const dto = plainToInstance(dtoClass, fields);
  const errors = validateSync(dto, { whitelist: true, forbidNonWhitelisted: true });
  return errors.length > 0 ? { invalid: Object.keys(flattenErrors(errors)) } : { dto };
}

// AquaCo: SOAP-style XML over HTTP, one endpoint, operation chosen by the
// request element (docs/design/billers/aquaco.md). Business faults are HTTP 500
// with a SOAP Fault; a request that fails shape checks is HTTP 400.
// Delay and DOWN are applied by FailureSwitchMiddleware before this runs.
@Controller('soap')
export class AquaCoController {
  constructor(
    private readonly store: AquaCoStore,
    @Inject(BILLER_SWITCHES) private readonly switches: BillerSwitches,
  ) {}

  @Post('water')
  @HttpCode(200)
  handle(@Body() body: unknown, @Res({ passthrough: true }) res: Response): string {
    const reply = this.dispatch(body);
    res.status(reply.status).type('text/xml; charset=utf-8');
    return reply.xml;
  }

  private dispatch(body: unknown): SoapReply {
    const request = parseSoapRequest(body);
    if (!request) {
      return this.badRequest('Malformed SOAP request');
    }

    switch (request.operation) {
      case 'GetWaterBill':
        return this.getWaterBill(request.fields);
      case 'PayWaterBill':
        return this.payWaterBill(request.fields);
      case 'QueryWaterPayment':
        return this.queryWaterPayment(request.fields);
      default:
        return this.badRequest('Unknown operation');
    }
  }

  private getWaterBill(fields: Record<string, unknown>): SoapReply {
    const checked = validateFields(GetWaterBillRequestDto, fields);
    if ('invalid' in checked) {
      return this.invalidRequest(checked.invalid);
    }

    const { SubscriberNo } = checked.dto;
    if (SubscriberNo === NO_SUBSCRIBER) {
      return this.fault('AQ-404', 'Subscriber or invoice not found');
    }
    return this.ok('GetWaterBill', { SubscriberNo, ...INVOICE });
  }

  private payWaterBill(fields: Record<string, unknown>): SoapReply {
    const checked = validateFields(PayWaterBillRequestDto, fields);
    if ('invalid' in checked) {
      return this.invalidRequest(checked.invalid);
    }
    const { PayLinkTxRef } = checked.dto;

    const existing = this.store.find(PayLinkTxRef);
    return this.replay(existing ?? this.decide(checked.dto));
  }

  // First time this PayLinkTxRef is seen: the switch or the amount decides.
  private decide(dto: PayWaterBillRequestDto): AquaCoPaymentRecord {
    const { mode, errorCode } = this.switches.snapshot();

    if (mode === 'ERROR') {
      return this.store.refuse(
        dto.PayLinkTxRef,
        errorCode ?? DEFAULT_REFUSAL_CODE,
        'Payment refused by AquaCo',
      );
    }
    if (new Decimal(dto.PaidAmount).gt(INVOICE.DueAmount)) {
      return this.store.refuse(
        dto.PayLinkTxRef,
        'AQ-OVERPAY',
        'Paid amount exceeds bill due amount',
      );
    }
    return this.store.settle(dto.PayLinkTxRef);
  }

  private queryWaterPayment(fields: Record<string, unknown>): SoapReply {
    const checked = validateFields(QueryWaterPaymentRequestDto, fields);
    if ('invalid' in checked) {
      return this.invalidRequest(checked.invalid);
    }

    const { PayLinkTxRef } = checked.dto;
    const record = this.store.find(PayLinkTxRef);
    if (!record) {
      return this.ok('QueryWaterPayment', { PayLinkTxRef, Status: 'AQ-TX-NOT-FOUND' });
    }
    if (record.status === 'REFUSED') {
      return this.ok('QueryWaterPayment', {
        PayLinkTxRef,
        Status: 'REFUSED',
        ErrorCode: record.errorCode,
      });
    }
    return this.ok('QueryWaterPayment', {
      PayLinkTxRef,
      Status: 'SETTLED',
      AquaTxId: record.aquaTxId,
    });
  }

  // The reply for a stored payment outcome: used for the first answer and for repeats.
  private replay(record: AquaCoPaymentRecord): SoapReply {
    if (record.status === 'REFUSED') {
      return this.fault(record.errorCode, record.errorDetail);
    }
    return this.ok('PayWaterBill', {
      ResultCode: 'AQ-000',
      Status: 'SETTLED',
      AquaTxId: record.aquaTxId,
    });
  }

  private ok(operation: string, fields: Record<string, string>): SoapReply {
    return { status: 200, xml: soapResponse(operation, fields) };
  }

  private fault(errorCode: string, errorDetail: string): SoapReply {
    return { status: 500, xml: soapFault('Server', errorCode, errorDetail) };
  }

  private invalidRequest(fieldNames: string[]): SoapReply {
    return this.badRequest(`Invalid request: ${fieldNames.join(', ')}`);
  }

  private badRequest(detail: string): SoapReply {
    return { status: 400, xml: soapFault('Client', 'AQ-BAD-REQUEST', detail) };
  }
}
