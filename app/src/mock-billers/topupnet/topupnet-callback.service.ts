import { Inject, Injectable, Logger } from '@nestjs/common';
import { BillerSwitches } from '../switches/biller-switches';
import { BILLER_SWITCHES } from '../tokens';
import { CallbackStatus } from './topupnet.dto';
import { TopUpNetStore, TopUpRecord } from './topupnet.store';

const DELIVERY_TIMEOUT_MS = 5000;

export interface CallbackDelivery {
  delivered: boolean;
  httpStatus: number | null;
  error: string | null;
}

export interface CallbackResult {
  callbackId: string;
  status: CallbackStatus;
  deliveries: CallbackDelivery[];
}

// Sends TopUpNet callbacks (docs/design/billers/topupnet.md section 2.2) to the
// callbackUrl of the original request. With the duplicateCallback switch on, the
// same callback body is sent twice. A failed delivery is reported, never thrown:
// the mock does not retry, so PayLink's own reconciliation has to cope.
@Injectable()
export class TopUpNetCallbackService {
  private readonly logger = new Logger(TopUpNetCallbackService.name);

  constructor(
    private readonly store: TopUpNetStore,
    @Inject(BILLER_SWITCHES) private readonly switches: BillerSwitches,
  ) {}

  async send(
    record: TopUpRecord,
    status: CallbackStatus,
    reasonCode: string | null,
    callbackId?: string,
  ): Promise<CallbackResult> {
    this.store.finish(record.paymentReference, status, reasonCode);

    const id = callbackId ?? this.store.nextCallbackId();
    const payload = {
      callbackId: id,
      paymentReference: record.paymentReference,
      billerTxId: record.billerTxId,
      amount: record.amount,
      currency: record.currency,
      status,
      reasonCode,
      completedAtUtc: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    };

    const copies = this.switches.snapshot().duplicateCallback ? 2 : 1;
    const deliveries: CallbackDelivery[] = [];
    for (let copy = 0; copy < copies; copy++) {
      deliveries.push(await this.post(record.callbackUrl, payload));
    }
    return { callbackId: id, status, deliveries };
  }

  private async post(url: string, payload: object): Promise<CallbackDelivery> {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'manual',
        signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
      });
      await response.text();
      return { delivered: response.ok, httpStatus: response.status, error: null };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Callback to ${url} failed: ${message}`);
      return { delivered: false, httpStatus: null, error: message };
    }
  }
}
