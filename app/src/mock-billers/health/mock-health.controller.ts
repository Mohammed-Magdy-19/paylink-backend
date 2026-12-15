import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BillerMode, BillerSwitches } from '../switches/biller-switches';
import { BILLER_CODE, BILLER_SWITCHES } from '../tokens';

interface MockHealth {
  status: 'ok' | 'down';
  biller: string;
  mode: BillerMode;
}

// Liveness of one mock biller, used by the compose health check and by the
// circuit breaker's half-open probe. It answers 503 only in DOWN mode, so a
// probe fails during a simulated outage. ERROR mode is still "up".
@Controller('health')
export class MockHealthController {
  constructor(
    @Inject(BILLER_CODE) private readonly billerCode: string,
    @Inject(BILLER_SWITCHES) private readonly switches: BillerSwitches,
  ) {}

  @Get()
  check(): MockHealth {
    const { mode } = this.switches.snapshot();

    if (mode === 'DOWN') {
      throw new ServiceUnavailableException({
        status: 'down',
        biller: this.billerCode,
        mode,
      });
    }
    return { status: 'ok', biller: this.billerCode, mode };
  }
}
