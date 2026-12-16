import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { IsEgyptianPhone, Trim } from '../../../shared';

export class RegisterCustomerDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name!: string;

  @Trim()
  @IsEgyptianPhone()
  phoneNumber!: string;
}
