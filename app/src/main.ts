import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import {
  createGatewayIdentityMiddleware,
  createValidationPipe,
} from './shared';

// Single entry point for the PayLink application.
async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.use(createGatewayIdentityMiddleware(process.env.GATEWAY_AUTH_SECRET));
  app.useGlobalPipes(createValidationPipe());
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
}

void bootstrap();
