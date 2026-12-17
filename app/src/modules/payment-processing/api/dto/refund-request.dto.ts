import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Trim } from '../../../../shared';

export class CreateRefundRequestDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class ReviewRefundRequestDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}
