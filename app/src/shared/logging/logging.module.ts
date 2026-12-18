import { randomUUID } from 'node:crypto';
import type { DynamicModule } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { LoggerModule } from 'nestjs-pino';

export const CORRELATION_ID_HEADER = 'x-correlation-id';

export interface LoggingModuleOptions {
  readonly silent?: boolean;
}

export function createCorrelationIdMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const incoming = req.headers[CORRELATION_ID_HEADER];
    const correlationId =
      typeof incoming === 'string' && incoming.trim().length > 0
        ? incoming.trim()
        : randomUUID();
    req.headers[CORRELATION_ID_HEADER] = correlationId;
    res.setHeader(CORRELATION_ID_HEADER, correlationId);
    next();
  };
}

export function createLoggingModule(
  options: LoggingModuleOptions = {},
): DynamicModule {
  return LoggerModule.forRoot({
    pinoHttp: {
      level: options.silent ? 'silent' : (process.env.LOG_LEVEL ?? 'info'),
      genReqId: (req) => {
        const header = req.headers[CORRELATION_ID_HEADER];
        return typeof header === 'string' && header.trim().length > 0
          ? header.trim()
          : randomUUID();
      },
      customProps: (req) => ({
        correlationId: req.headers[CORRELATION_ID_HEADER],
      }),
      redact: ['req.headers.authorization'],
    },
  });
}
