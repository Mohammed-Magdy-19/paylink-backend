import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDefined,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MoneyString, Trim } from '../../../../shared';

export class BillerFieldDefinitionDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  key!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  label!: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  pattern?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  minLength?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxLength?: number;

  @IsBoolean()
  required!: boolean;
}

export class BillerServiceDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  code!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  serviceType!: string;

  @MoneyString()
  minAmount!: string;

  @MoneyString()
  maxAmount!: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsDefined()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BillerFieldDefinitionDto)
  fields!: BillerFieldDefinitionDto[];
}

export class CreateBillerDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  code!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name!: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  protocol!: string;

  @IsBoolean()
  supportsLiveInquiry!: boolean;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsDefined()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BillerServiceDto)
  services!: BillerServiceDto[];
}
