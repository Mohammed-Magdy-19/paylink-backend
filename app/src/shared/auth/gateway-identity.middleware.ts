import { createHmac, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { GatewayIdentity } from './gateway-identity';

interface AuthenticatedRequest extends Request {
  user?: GatewayIdentity;
}

export function signGatewayToken(
  identity: GatewayIdentity,
  secret: string,
): string {
  const payload = Buffer.from(JSON.stringify(identity), 'utf8').toString(
    'base64url',
  );
  const sig = createHmac('sha256', secret).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

export function verifyGatewayToken(
  token: string,
  secret: string,
): GatewayIdentity | undefined {
  const parts = token.split('.');
  if (parts.length !== 2) {
    return undefined;
  }
  const [payloadB64, sigHex] = parts;
  if (!payloadB64 || !sigHex) {
    return undefined;
  }

  const expectedHex = createHmac('sha256', secret)
    .update(payloadB64)
    .digest('hex');
  const sigBuf = Buffer.from(sigHex, 'utf8');
  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  if (
    sigBuf.length !== expectedBuf.length ||
    !timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8'),
    ) as Partial<GatewayIdentity>;
    if (
      typeof parsed.accountId === 'string' &&
      typeof parsed.role === 'string'
    ) {
      return { accountId: parsed.accountId, role: parsed.role };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function createGatewayIdentityMiddleware(
  secret: string | undefined = process.env.GATEWAY_AUTH_SECRET,
) {
  return (
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction,
  ): void => {
    const authHeader = req.headers.authorization;
    if (
      secret &&
      typeof authHeader === 'string' &&
      authHeader.startsWith('Bearer ')
    ) {
      const token = authHeader.slice('Bearer '.length).trim();
      const identity = verifyGatewayToken(token, secret);
      if (identity) {
        req.user = identity;
      }
    }
    next();
  };
}
