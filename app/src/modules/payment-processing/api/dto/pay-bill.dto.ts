import { IsObject, IsUUID } from 'class-validator';
import { MoneyString } from '../../../../shared';

export class PayBillDto {
  @IsUUID('4')
  idempotencyKey!: string;

  @IsUUID()
  walletId!: string;

  @IsUUID()
  billerId!: string;

  @IsObject()
  fields!: Record<string, unknown>;

  @MoneyString()
  amount!: string;
}
