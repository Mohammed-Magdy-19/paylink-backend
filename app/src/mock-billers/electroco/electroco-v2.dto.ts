import { IsIn, IsInt, IsPositive, IsString, IsUUID, Length } from 'class-validator';

// POST /v2/settlements of ElectroCo v2.
export class ElectroCoV2PayDto {
  @IsString()
  @Length(1, 64)
  clientTxRef!: string;

  @IsUUID('4')
  requestId!: string;

  @IsString()
  @Length(1, 64)
  meterAccount!: string;

  @IsString()
  @Length(1, 64)
  invoiceId!: string;

  @IsInt()
  @IsPositive()
  amountPiasters!: number;

  @IsIn(['EGP'])
  currencyCode!: 'EGP';
}
