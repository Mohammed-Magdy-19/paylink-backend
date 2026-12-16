// Whether a failed HTTP call could have been accepted by the biller (Q43).
export type TransportFailure = 'NOT_ACCEPTED' | 'MAYBE_ACCEPTED';

export function classifyTransportFailure(error: unknown): TransportFailure {
  throw new Error(`not implemented: ${typeof error}`);
}
