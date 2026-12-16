import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Trim } from '../../../shared';

class AccountReasonDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class UpgradeAccountDto extends AccountReasonDto {}

export class BlockAccountDto extends AccountReasonDto {}

export class UnblockAccountDto extends AccountReasonDto {}
