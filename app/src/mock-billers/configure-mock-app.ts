import { NestExpressApplication } from '@nestjs/platform-express';
import { createMockValidationPipe } from './validation/validation.config';

// Settings every mock biller application needs. Call it before init/listen.
export function configureMockApp(app: NestExpressApplication): void {
  app.useGlobalPipes(createMockValidationPipe());
  // AquaCo speaks SOAP over text/xml; keep the body as text for the XML parser.
  app.useBodyParser('text', { type: ['text/xml', 'application/xml'] });
}
