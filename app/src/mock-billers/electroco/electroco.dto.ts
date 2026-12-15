import { IsIn, IsString, IsUUID, Length } from 'class-validator';
import { MoneyString } from '../validation/money-string.decorator';

// POST /v1/payments of ElectroCo v1 (docs/design/billers/electroco-v1.md).
// Shape checks only; ElectroCo itself decides whether to confirm or refuse.
export class ElectroCoPayDto {
  @IsString()
  @Length(1, 64)
  paymentReference!: string;

  @IsUUID('4')
  idempotencyKey!: string;

  @IsString()
  @Length(1, 64)
  meterNumber!: string;

  @IsString()
  @Length(1, 64)
  billReference!: string;

  @MoneyString()
  amount!: string;

  @IsIn(['EGP'])
  currency!: 'EGP';
}
