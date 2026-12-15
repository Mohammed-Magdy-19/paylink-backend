import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { configureMockApp } from '../../src/mock-billers';

// Booting a Nest application is slow on a cold start (ts-jest compiles on first
// use, and Jest runs the suites in parallel workers). On a busy Windows laptop the
// first test of a suite took longer than Jest's 5 s default, so every suite that
// uses this helper gets a roomier limit.
jest.setTimeout(30_000);

// Builds a Nest application from the given module the same way the mock biller
// entry point does (global validation pipe, text/xml body parser).
export async function createMockApp(
  moduleClass: new () => unknown,
): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [moduleClass],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureMockApp(app);
  await app.init();
  return app;
}
