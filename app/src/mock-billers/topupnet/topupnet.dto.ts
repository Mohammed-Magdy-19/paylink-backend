import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  IsUrl,
  Length,
  Matches,
} from 'class-validator';
import { ERROR_CODE_PATTERN } from '../switches/biller-switches';
import { MoneyString } from '../validation/money-string.decorator';

// POST /v1/topups of TopUpNet (docs/design/billers/topupnet.md). Shape checks only.
export class TopUpRequestDto {
  @IsString()
  @Length(1, 64)
  paymentReference!: string;

  @IsUUID('4')
  idempotencyKey!: string;

  // Egyptian mobile number shape: 11 digits starting with 01.
  @Matches(/^01[0-9]{9}$/)
  phoneNumber!: string;

  @MoneyString()
  amount!: string;

  @IsIn(['EGP'])
  currency!: 'EGP';

  // Where the callback is POSTed. A service name such as http://app:3000/... is
  // allowed, so the top-level domain is not required.
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true, require_tld: false })
  callbackUrl!: string;
}

export const CALLBACK_STATUSES = ['success', 'failed'] as const;

export type CallbackStatus = (typeof CALLBACK_STATUSES)[number];

// POST /_control/callbacks: ask the mock to send a callback now.
export class SendCallbackDto {
  @IsString()
  @Length(1, 64)
  paymentReference!: string;

  @IsIn(CALLBACK_STATUSES)
  status!: CallbackStatus;

  @IsOptional()
  @IsString()
  @Matches(ERROR_CODE_PATTERN)
  reasonCode?: string;

  // Reuse an id to send the same callback again; leave it out for a new one.
  @IsOptional()
  @IsString()
  @Matches(ERROR_CODE_PATTERN)
  callbackId?: string;
}
