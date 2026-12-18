import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import {
  createCorrelationIdMiddleware,
  createGatewayIdentityMiddleware,
  createOpenApiDocument,
  createValidationPipe,
  mountOpenApiEndpoints,
} from './shared';

// Single entry point for the PayLink application.
async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.use(createCorrelationIdMiddleware());
  app.use(createGatewayIdentityMiddleware(process.env.GATEWAY_AUTH_SECRET));
  app.useGlobalPipes(createValidationPipe());
  mountOpenApiEndpoints(app, createOpenApiDocument(app));
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
}

void bootstrap();
