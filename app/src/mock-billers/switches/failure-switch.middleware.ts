import { Inject, Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { BILLER_CODE, BILLER_SWITCHES } from '../tokens';
import { BillerSwitches } from './biller-switches';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Applies the delay and DOWN switches to the business routes of a mock biller.
// ERROR mode is not handled here: each biller refuses in its own format.
@Injectable()
export class FailureSwitchMiddleware implements NestMiddleware {
  constructor(
    @Inject(BILLER_CODE) private readonly billerCode: string,
    @Inject(BILLER_SWITCHES) private readonly switches: BillerSwitches,
  ) {}

  async use(_req: Request, res: Response, next: NextFunction): Promise<void> {
    const { mode, delayMs } = this.switches.snapshot();

    // A biller that is down refuses at once; it does not wait for the delay.
    if (mode === 'DOWN') {
      res.status(503).json({ errorCode: 'MOCK_BILLER_DOWN', biller: this.billerCode });
      return;
    }

    if (delayMs > 0) {
      await sleep(delayMs);
    }
    next();
  }
}
