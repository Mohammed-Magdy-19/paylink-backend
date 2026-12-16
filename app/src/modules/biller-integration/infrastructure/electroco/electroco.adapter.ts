import { HttpService } from '@nestjs/axios';
import { BillerCode } from '../../domain/biller.model';
import {
  BillerInquiryRequest,
  BillerInquiryResult,
  BillerPayOutcome,
  BillerPayRequest,
  BillerStatusRequest,
  BillerStatusResult,
} from '../../domain/biller.model';
import { BillerAdapter } from '../../ports/biller-adapter.port';

// ElectroCo v1: synchronous REST / JSON (docs/design/billers/electroco-v1.md).
export class ElectroCoAdapter implements BillerAdapter {
  readonly billerCode: BillerCode = 'ELECTROCO';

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
