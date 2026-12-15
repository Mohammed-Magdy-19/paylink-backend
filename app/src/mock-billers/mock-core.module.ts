import { DynamicModule, Module } from '@nestjs/common';
import { MockHealthController } from './health/mock-health.controller';
import { MockBillerCode } from './mock-biller-code';
import { BillerSwitches } from './switches/biller-switches';
import { SwitchesController } from './switches/switches.controller';
import { BILLER_CODE, BILLER_SWITCHES } from './tokens';

// The parts every mock biller shares: GET /health, the /_control/switches
// endpoints, and the switch state that the biller's own controllers read.
@Module({})
export class MockCoreModule {
  static forBiller(
    code: MockBillerCode,
    env: NodeJS.ProcessEnv = process.env,
  ): DynamicModule {
    return {
      module: MockCoreModule,
      controllers: [MockHealthController, SwitchesController],
      providers: [
        { provide: BILLER_CODE, useValue: code },
        // A factory, so every application instance gets its own switch state.
        { provide: BILLER_SWITCHES, useFactory: () => BillerSwitches.fromEnv(env) },
      ],
      exports: [BILLER_CODE, BILLER_SWITCHES],
    };
  }
}
