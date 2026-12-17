import { BillerRefusalReason } from '../../domain/biller-error-code';
import { readString } from '../http/wire';

// TopUpNet wire types (docs/design/billers/topupnet.md). They never leave
// infrastructure/: the adapter turns them into canonical models.

export type TopUpNetStatus = 'accepted' | 'success' | 'failed';

export interface TopUpNetTopUpDto {
  readonly status: TopUpNetStatus;
  readonly billerTxId: string | null;
  readonly reasonCode: string | null;
}

const STATUSES: readonly string[] = ['accepted', 'success', 'failed'];

export function readTopUp(data: unknown): TopUpNetTopUpDto | null {
  const status = readString(data, 'status');
  if (status === null || !STATUSES.includes(status)) {
    return null;
  }
  return {
    status: status as TopUpNetStatus,
    billerTxId: readString(data, 'billerTxId'),
    reasonCode: readString(data, 'reasonCode'),
  };
}

// A synchronous refusal carries errorCode; a failed status carries reasonCode.
export function readRefusalCode(data: unknown): string | null {
  return readString(data, 'errorCode') ?? readString(data, 'reasonCode');
}

const REFUSAL_REASONS: Readonly<Record<string, BillerRefusalReason>> = {
  TN_INVALID_MSISDN: 'INVALID_ACCOUNT',
};

// A TopUpNet code PayLink does not know is still a refusal: OTHER.
export function refusalReasonOf(code: string | null): BillerRefusalReason {
  return (code !== null && REFUSAL_REASONS[code]) || 'OTHER';
}
