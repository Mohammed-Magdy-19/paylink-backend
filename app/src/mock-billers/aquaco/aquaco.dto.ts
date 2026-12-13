import { IsIn, IsString, IsUUID, Length } from 'class-validator';
import { MoneyString } from '../validation/money-string.decorator';

// Request elements of AquaCo (docs/design/billers/aquaco.md). The XML is parsed
// first and these classes then check the shape of the parsed elements. Element
// names keep the contract's PascalCase.

export class GetWaterBillRequestDto {
  @IsString()
  @Length(1, 64)
  SubscriberNo!: string;
}

export class PayWaterBillRequestDto {
  @IsString()
  @Length(1, 64)
  PayLinkTxRef!: string;

  @IsUUID('4')
  IdempotencyToken!: string;

  @IsString()
  @Length(1, 64)
  SubscriberNo!: string;

  @IsString()
  @Length(1, 64)
  InvoiceCode!: string;

  @MoneyString()
  PaidAmount!: string;

  @IsIn(['EGP'])
  CurrencyCode!: 'EGP';
}

export class QueryWaterPaymentRequestDto {
  @IsString()
  @Length(1, 64)
  PayLinkTxRef!: string;
}
