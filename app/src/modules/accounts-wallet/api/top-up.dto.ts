import { IsIn } from 'class-validator';
import { MoneyString } from '../../../shared';

export class TopUpDto {
  @MoneyString()
  amount!: string;

  @IsIn(['card', 'agent_cash'])
  method!: 'card' | 'agent_cash';
}
