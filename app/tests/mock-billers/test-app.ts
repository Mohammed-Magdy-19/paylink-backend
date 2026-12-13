import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { configureMockApp } from '../../src/mock-billers';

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
