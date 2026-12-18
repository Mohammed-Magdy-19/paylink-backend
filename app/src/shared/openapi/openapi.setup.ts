import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('PayLink API')
    .setDescription('Bill-payment and wallet backend for Egypt')
    .setVersion('2.0.0')
    .addBearerAuth()
    .build();

  return SwaggerModule.createDocument(app, config);
}

export function mountOpenApiEndpoints(
  app: INestApplication,
  document: OpenAPIObject,
): void {
  const httpAdapter = app.getHttpAdapter();

  httpAdapter.get('/docs-json', (_req: Request, res: Response) => {
    res.json(document);
  });

  httpAdapter.get('/docs', (_req: Request, res: Response) => {
    res.type('text/html').send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>PayLink API Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.ui = SwaggerUIBundle({ url: '/docs-json', dom_id: '#swagger-ui' });
  </script>
</body>
</html>`);
  });
}
