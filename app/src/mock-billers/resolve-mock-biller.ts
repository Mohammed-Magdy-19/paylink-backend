import { Type } from '@nestjs/common';
import { AquaCoMockModule } from './aquaco/aquaco-mock.module';
import { ElectroCoMockModule } from './electroco/electroco-mock.module';
import { MOCK_BILLER_CODES, MockBillerCode, isMockBillerCode } from './mock-biller-code';
import { TopUpNetMockModule } from './topupnet/topupnet-mock.module';

// Host ports from ADR-005. PORT overrides them.
const DEFAULT_PORTS: Record<MockBillerCode, number> = {
  electroco: 4001,
  aquaco: 4002,
  topupnet: 4003,
};

const MODULES: Record<MockBillerCode, Type<unknown>> = {
  electroco: ElectroCoMockModule,
  aquaco: AquaCoMockModule,
  topupnet: TopUpNetMockModule,
};

export interface MockBillerRuntime {
  code: MockBillerCode;
  module: Type<unknown>;
  port: number;
}

function parsePort(raw: string | undefined, fallback: number): number {
  if (raw === undefined) {
    return fallback;
  }
  const port = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be a whole number from 1 to 65535, got "${raw}"`);
  }
  return port;
}

// Reads which mock biller this container runs (MOCK_BILLER) and where it listens.
// Throws a clear error instead of starting with a wrong setting.
export function resolveMockBiller(env: NodeJS.ProcessEnv): MockBillerRuntime {
  const code = env.MOCK_BILLER;
  if (!isMockBillerCode(code)) {
    throw new Error(
      `MOCK_BILLER must be one of ${MOCK_BILLER_CODES.join(', ')}, got ${JSON.stringify(code)}`,
    );
  }
  return { code, module: MODULES[code], port: parsePort(env.PORT, DEFAULT_PORTS[code]) };
}
