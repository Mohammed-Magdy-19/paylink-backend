import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { configureMockApp } from './configure-mock-app';
import { resolveMockBiller } from './resolve-mock-biller';

// Entry point of one mock biller container (ADR-005):
//   MOCK_BILLER=electroco|aquaco|topupnet node dist/mock-billers/main.js
async function bootstrap(): Promise<void> {
  const { code, module, port } = resolveMockBiller(process.env);

  const app = await NestFactory.create<NestExpressApplication>(module);
  configureMockApp(app);
  app.enableShutdownHooks();
  await app.listen(port, '0.0.0.0');

  Logger.log(`Mock biller ${code} listening on port ${port}`, 'MockBiller');
}

bootstrap().catch((error: unknown) => {
  Logger.error(error instanceof Error ? error.message : String(error), 'MockBiller');
  process.exit(1);
});
