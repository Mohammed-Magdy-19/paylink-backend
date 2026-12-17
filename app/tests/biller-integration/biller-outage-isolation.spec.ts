import { AquaCoMockModule } from '../../src/mock-billers';
import { Money } from '../../src/shared';
import { BillerPayOutcome } from '../../src/modules/biller-integration';
import { loadBillerIntegrationConfig } from '../../src/modules/biller-integration/application/biller-integration-config';
import { createBillerAdapters } from '../../src/modules/biller-integration/application/create-biller-adapters';
import { billerEnv } from './support/biller-env';
import { RunningMockBiller, startMockBiller } from './support/mock-biller-server';

// NFR-3: a biller outage does not stop payments to other billers.
// ElectroCo points at a port nobody listens on (connection refused); AquaCo is
// the real mock, reached over real HTTP through the real adapters.
const CLOSED_PORT_URL = 'http://127.0.0.1:9';

describe('NFR-3 biller outage isolation (real adapters, real HTTP)', () => {
  let aquaMock: RunningMockBiller;

  beforeAll(async () => {
    aquaMock = await startMockBiller(AquaCoMockModule);
  });
  afterAll(() => aquaMock.stop());

  it('test_electroco_down_50_aquaco_payments_still_succeed', async () => {
    aquaMock.switches.reset();
    const config = loadBillerIntegrationConfig({
      BILLERS_ENABLED: 'ELECTROCO,AQUACO',
      ...billerEnv('ELECTROCO', CLOSED_PORT_URL, { BREAKER_FAILURE_THRESHOLD: '3' }),
      ...billerEnv('AQUACO', aquaMock.baseUrl, { MAX_CONCURRENT: '10', QUEUE_SIZE: '50' }),
    });
    const [electro, aqua] = createBillerAdapters(config);

    // ElectroCo fails until its breaker opens, then refuses without calling it.
    const electroOutcomes: BillerPayOutcome[] = [];
    for (let i = 0; i < 6; i += 1) {
      electroOutcomes.push(
        await electro.pay({
          billerCode: 'ELECTROCO',
          paymentReference: `PAY-EL-${i}`,
          idempotencyKey: `6b2f6c1a-9b41-4a7e-8c1e-22c9a11000${String(i).padStart(2, '0')}`,
          fields: { meterNumber: 'EG-EL-904210', billReference: 'EL-BILL-202611-8812' },
          amount: Money.fromString('350.00'),
        }),
      );
    }

    const aquaOutcomes = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        aqua.pay({
          billerCode: 'AQUACO',
          paymentReference: `PAY-AQ-${i}`,
          idempotencyKey: `9e4b1a00-7d12-4c22-91a3-0000000003${String(i).padStart(2, '0')}`,
          fields: { subscriberNo: 'WTR-440192', billReference: 'AQ-INV-99210' },
          amount: Money.fromString('120.00'),
        }),
      ),
    );

    expect(electroOutcomes.every((outcome) => outcome.status === 'UNAVAILABLE')).toBe(true);
    // AquaCo error rate = 0%: every payment is confirmed, none refused or failed.
    expect(aquaOutcomes.map((outcome) => outcome.status)).toEqual(Array(50).fill('CONFIRMED'));
  });
});
