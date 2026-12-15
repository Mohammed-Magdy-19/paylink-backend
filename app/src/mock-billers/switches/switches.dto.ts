import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import { BILLER_MODES, BillerMode, ERROR_CODE_PATTERN } from './biller-switches';

// Shape checks only (layer 1 of the validation standard). These switches are
// test controls for the mock, not business limits.
export class UpdateSwitchesDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  delayMs?: number;

  @IsOptional()
  @IsIn(BILLER_MODES)
  mode?: BillerMode;

  // null clears the code (IsOptional lets null through).
  @IsOptional()
  @IsString()
  @Matches(ERROR_CODE_PATTERN)
  errorCode?: string | null;

  @IsOptional()
  @IsBoolean()
  duplicateCallback?: boolean;

  @IsOptional()
  @IsBoolean()
  autoCallback?: boolean;
}
