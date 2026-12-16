import { HttpService } from '@nestjs/axios';

export interface BillerHttpOptions {
  readonly baseUrl: string;
  // The longest the biller may take to answer one request.
  readonly timeoutMs: number;
  // Connections this biller may hold open at once (its own HTTP agent).
  readonly maxSockets: number;
}

// One HTTP client per biller, with its own agent, so a slow biller can only
// use its own connections (bulkhead).
export function createBillerHttp(options: BillerHttpOptions): HttpService {
  throw new Error(`not implemented: ${options.baseUrl}`);
}
