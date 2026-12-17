import { HttpService } from '@nestjs/axios';
import axios, { AxiosRequestConfig, isAxiosError } from 'axios';
import { Agent as HttpAgent } from 'node:http';
import { Agent as HttpsAgent } from 'node:https';
import { firstValueFrom } from 'rxjs';
import { classifyTransportFailure, TransportFailure } from './transport-failure';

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
  const agentOptions = { keepAlive: true, maxSockets: options.maxSockets };
  return new HttpService(
    axios.create({
      baseURL: options.baseUrl,
      timeout: options.timeoutMs,
      httpAgent: new HttpAgent(agentOptions),
      httpsAgent: new HttpsAgent(agentOptions),
    }),
  );
}

export interface HttpReply {
  readonly status: number;
  readonly data: unknown;
}

export type HttpResult =
  | { readonly kind: 'reply'; readonly reply: HttpReply }
  | {
      readonly kind: 'failure';
      readonly failure: TransportFailure;
      readonly cause: unknown;
    };

const SERVICE_UNAVAILABLE = 503;

// Sends one request and never throws. A biller that answers at all gives a
// reply, whatever the status: the adapter reads it. HTTP 503 and failures with
// no answer become a failure that says whether the request could have been
// accepted (Q43). Nothing here retries.
export async function sendRequest(
  http: HttpService,
  config: AxiosRequestConfig,
): Promise<HttpResult> {
  try {
    const response = await firstValueFrom(http.request<unknown>(config));
    return { kind: 'reply', reply: { status: response.status, data: response.data } };
  } catch (error: unknown) {
    if (
      isAxiosError(error) &&
      error.response !== undefined &&
      error.response.status !== SERVICE_UNAVAILABLE
    ) {
      return {
        kind: 'reply',
        reply: { status: error.response.status, data: error.response.data },
      };
    }
    return { kind: 'failure', failure: classifyTransportFailure(error), cause: error };
  }
}
