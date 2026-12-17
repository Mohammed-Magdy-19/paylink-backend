import { isAxiosError } from 'axios';

// Whether a failed HTTP call could have been accepted by the biller (Q43).
// NOT_ACCEPTED: the request certainly did not reach a working biller, so a
// payment can be refused safely. MAYBE_ACCEPTED: it may have been processed, so
// a payment must stay Unknown and is never refunded automatically (rule 4).
export type TransportFailure = 'NOT_ACCEPTED' | 'MAYBE_ACCEPTED';

const NEVER_CONNECTED_CODES: ReadonlySet<string> = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
]);

const SERVICE_UNAVAILABLE = 503;

export function classifyTransportFailure(error: unknown): TransportFailure {
  if (!isAxiosError(error)) {
    return 'MAYBE_ACCEPTED';
  }
  if (error.response?.status === SERVICE_UNAVAILABLE) {
    return 'NOT_ACCEPTED';
  }
  if (error.code !== undefined && NEVER_CONNECTED_CODES.has(error.code)) {
    return 'NOT_ACCEPTED';
  }
  // Timeouts, resets and every other answer: the biller may have processed it.
  return 'MAYBE_ACCEPTED';
}
