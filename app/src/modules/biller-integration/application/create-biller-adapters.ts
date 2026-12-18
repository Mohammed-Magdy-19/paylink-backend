import { BillerAdapter } from '../ports/biller-adapter.port';
import { AquaCoAdapter } from '../infrastructure/aquaco/aquaco.adapter';
import { ElectroCoAdapter } from '../infrastructure/electroco/electroco.adapter';
import { ElectroCoV2Adapter } from '../infrastructure/electroco/electroco-v2.adapter';
import { createBillerHttp } from '../infrastructure/http/biller-http';
import { TestBillerAdapter } from '../infrastructure/testbiller/test-biller.adapter';
import { TopUpNetAdapter } from '../infrastructure/topupnet/topupnet.adapter';
import { ResilientBillerAdapter } from '../resilience/resilient-biller-adapter';
import { BillerConnectionConfig, BillerIntegrationConfig } from './biller-integration-config';

// Builds the real adapter of every enabled biller, each with its own HTTP
// client and agent, wrapped in its own breaker, bulkhead and retry (Q46).
export function createBillerAdapters(config: BillerIntegrationConfig): BillerAdapter[] {
  return config.billers.map((biller) => new ResilientBillerAdapter(realAdapterFor(biller), biller));
}

function realAdapterFor(biller: BillerConnectionConfig): BillerAdapter {
  // The agent may hold as many sockets as the bulkhead admits calls, so the
  // agent never becomes a second, hidden queue.
  const http = createBillerHttp({
    baseUrl: biller.baseUrl,
    timeoutMs: biller.timeoutMs,
    maxSockets: biller.maxConcurrent,
  });
  switch (biller.code) {
    case 'ELECTROCO':
      if (biller.apiVersion === 'v2') {
        if (!biller.signingKey) {
          throw new Error('ELECTROCO v2 needs a signingKey');
        }
        return new ElectroCoV2Adapter(http, { signingKey: biller.signingKey });
      }
      return new ElectroCoAdapter(http);
    case 'AQUACO':
      return new AquaCoAdapter(http);
    case 'TOPUPNET':
      // The loader requires the callback URL for TopUpNet; a config built by
      // hand without it is a programming error, not something to default.
      if (biller.callbackUrl === null) {
        throw new Error('TOPUPNET needs a callbackUrl');
      }
      return new TopUpNetAdapter(http, { callbackUrl: biller.callbackUrl });
    case 'TESTBILLER':
      return new TestBillerAdapter(http);
  }
}
