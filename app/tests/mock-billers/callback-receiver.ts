import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

export type ReceivedCallback = Record<string, unknown>;

export interface CallbackReceiver {
  // Where TopUpNet should POST its callbacks (the "PayLink" side in tests).
  url: string;
  received: ReceivedCallback[];
  close(): Promise<void>;
}

// A tiny HTTP server that records the JSON bodies it receives and answers with
// the given status. It stands in for PayLink's callback endpoint.
export async function startCallbackReceiver(responseStatus = 200): Promise<CallbackReceiver> {
  const received: ReceivedCallback[] = [];
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      received.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as ReceivedCallback);
      res.writeHead(responseStatus).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}/callbacks/billers/topupnet`,
    received,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

export async function waitFor(condition: () => boolean, timeoutMs = 3000): Promise<void> {
  const startedAt = Date.now();
  while (!condition()) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error(`Timed out after ${timeoutMs} ms waiting for a condition`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

export function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
