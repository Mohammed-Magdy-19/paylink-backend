import { createHmac, timingSafeEqual } from 'node:crypto';

export const ELECTROCO_SIGNATURE_HEADER = 'x-electroco-signature';
export const ELECTROCO_TIMESTAMP_HEADER = 'x-electroco-timestamp';

export function signElectroCoV2Request(
  signingKey: string,
  method: string,
  path: string,
  timestamp: string,
  body?: unknown,
): string {
  const payload = body === undefined ? '' : JSON.stringify(body);
  return createHmac('sha256', signingKey)
    .update(`${method.toUpperCase()}:${path}:${timestamp}:${payload}`)
    .digest('hex');
}

export function verifyElectroCoV2Signature(
  signingKey: string,
  method: string,
  path: string,
  timestamp: string | undefined,
  signature: string | undefined,
  body?: unknown,
): boolean {
  if (!timestamp || !signature) {
    return false;
  }
  const expected = signElectroCoV2Request(signingKey, method, path, timestamp, body);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(signature, 'utf8');
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, actualBuf);
}
