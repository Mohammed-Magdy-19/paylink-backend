import {
  FraudCheckContext,
  FraudCheckDecision,
  FraudRuleName,
} from './fraud-check.types';

export interface FraudCheckHandler {
  readonly rule: FraudRuleName;
  setNext(handler: FraudCheckHandler): FraudCheckHandler;
  handle(context: FraudCheckContext): FraudCheckDecision;
}

export abstract class BaseFraudCheckHandler implements FraudCheckHandler {
  abstract readonly rule: FraudRuleName;
  private nextHandler: FraudCheckHandler | null = null;

  setNext(handler: FraudCheckHandler): FraudCheckHandler {
    this.nextHandler = handler;
    return handler;
  }

  handle(context: FraudCheckContext): FraudCheckDecision {
    const decision = this.evaluate(context);
    if (!decision.passed) {
      return decision;
    }

    if (this.nextHandler) {
      return this.nextHandler.handle(context);
    }

    return { passed: true };
  }

  protected abstract evaluate(context: FraudCheckContext): FraudCheckDecision;
}
