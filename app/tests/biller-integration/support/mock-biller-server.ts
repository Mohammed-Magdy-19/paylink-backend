import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AddressInfo } from 'node:net';
import { BillerSwitches, configureMockApp } from '../../../src/mock-billers';
import { BILLER_SWITCHES } from '../../../src/mock-billers/tokens';

// Booting a Nest application is slow on a cold start, and Jest runs suites in
// parallel workers, so suites that start a mock biller get a roomier limit.
jest.setTimeout(30_000);

export interface RunningMockBiller {
  readonly baseUrl: string;
  // The same object the mock reads, so a test changes its behaviour at once.
  readonly switches: BillerSwitches;
  get<T>(token: string | (new (...args: never[]) => T)): T;
  stop(): Promise<void>;
}

// Starts one real mock biller (C1) on a free local port. The real adapters are
// tested against it over real HTTP.
export async function startMockBiller(
  moduleClass: new () => unknown,
): Promise<RunningMockBiller> {
  const moduleRef = await Test.createTestingModule({
    imports: [moduleClass],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureMockApp(app);
  await app.listen(0, '127.0.0.1');

  const { port } = app.getHttpServer().address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    switches: app.get<BillerSwitches>(BILLER_SWITCHES),
    get: <T>(token: string | (new (...args: never[]) => T)) => app.get<T>(token),
    stop: () => app.close(),
  };
}
