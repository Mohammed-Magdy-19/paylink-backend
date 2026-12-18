import {
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { MoneyString, Trim } from '../../../../shared';

// Wire shape of the TopUpNet asynchronous callback
// (docs/design/billers/topupnet.md section 2.2). Business checks such as the
// unknown reference and duplicate callback live in the application service.
export class TopUpNetCallbackDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  callbackId!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  paymentReference!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  billerTxId!: string;

  @MoneyString()
  amount!: string;

  @Trim()
  @IsString()
  @IsIn(['EGP'])
  currency!: string;

  @Trim()
  @IsString()
  @IsIn(['success', 'failed'])
  status!: 'success' | 'failed';

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(128)
  reasonCode?: string | null;

  @Trim()
  @IsString()
  @IsISO8601()
  completedAtUtc!: string;
}
