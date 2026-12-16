export class TopUpDto {
  amount!: string;
  method!: 'card' | 'agent_cash';
}
