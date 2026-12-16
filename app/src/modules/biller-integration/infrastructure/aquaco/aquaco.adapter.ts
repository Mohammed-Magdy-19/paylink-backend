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

// AquaCo: SOAP-style XML over HTTP (docs/design/billers/aquaco.md).
export class AquaCoAdapter implements BillerAdapter {
  readonly billerCode: BillerCode = 'AQUACO';

  constructor(private readonly http: HttpService) {}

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
    return Promise.reject(new Error(`not implemented: ${typeof this.http}`));
  }
}
