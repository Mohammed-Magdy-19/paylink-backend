import { HttpService } from '@nestjs/axios';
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

export interface TopUpNetAdapterOptions {
  // Where TopUpNet sends its result later (handled by C5, not by this adapter).
  readonly callbackUrl: string;
}

// TopUpNet: asynchronous REST / JSON with a callback (docs/design/billers/topupnet.md).
export class TopUpNetAdapter implements BillerAdapter {
  readonly billerCode: BillerCode = 'TOPUPNET';

  constructor(
    private readonly http: HttpService,
    private readonly options: TopUpNetAdapterOptions,
  ) {}

  inquiry(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    return Promise.reject(new Error(`not implemented: ${request.billerCode}`));
  }

  pay(request: BillerPayRequest): Promise<BillerPayOutcome> {
    return Promise.reject(new Error(`not implemented: ${request.billerCode}`));
  }

  queryStatus(request: BillerStatusRequest): Promise<BillerStatusResult> {
    return Promise.reject(new Error(`not implemented: ${request.billerCode}`));
  }

  isAvailable(): Promise<boolean> {
    return Promise.reject(
      new Error(`not implemented: ${typeof this.http} ${this.options.callbackUrl}`),
    );
  }
}
