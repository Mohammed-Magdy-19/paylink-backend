import { IsDefined, IsObject, IsUUID } from 'class-validator';

export class InquiryDto {
  @IsUUID()
  billerId!: string;

  @IsDefined()
  @IsObject()
  fields!: Record<string, unknown>;
}
