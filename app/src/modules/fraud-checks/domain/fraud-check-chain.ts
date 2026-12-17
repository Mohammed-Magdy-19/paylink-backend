import { FraudCheckHandler } from './fraud-check.handler';
import { FraudCheckContext, FraudCheckDecision } from './fraud-check.types';

export class FraudCheckChain {
  private readonly head: FraudCheckHandler | null;

  constructor(handlers: readonly FraudCheckHandler[]) {
    if (handlers.length === 0) {
      this.head = null;
      return;
    }

    this.head = handlers[0];
    for (let i = 0; i < handlers.length - 1; i += 1) {
      handlers[i].setNext(handlers[i + 1]);
    }
  }

  evaluate(context: FraudCheckContext): FraudCheckDecision {
    if (!this.head) {
      return { passed: true };
    }
    return this.head.handle(context);
  }
}
