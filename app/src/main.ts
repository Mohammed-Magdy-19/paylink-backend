import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { createValidationPipe } from './shared';

// Single entry point for the PayLink Phase 1 skeleton.
async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(createValidationPipe());
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
}

void bootstrap();
