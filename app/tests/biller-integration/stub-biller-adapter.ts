import { Money } from '../../src/shared';
import { BillerAdapter } from '../../src/modules/biller-integration/ports/biller-adapter.port';

// A minimal adapter for factory tests. It only has to satisfy the port.
export function stubAdapter(billerCode: string): BillerAdapter {
  return {
    billerCode,
    inquiry: () =>
      Promise.resolve({
        billerCode,
        billReference: 'REF',
        customerName: null,
        amountDue: Money.zero(),
      }),
    pay: () =>
      Promise.resolve({ status: 'CONFIRMED', billerTransactionId: 'TX' }),
    queryStatus: () => Promise.resolve({ status: 'NOT_FOUND' }),
    isAvailable: () => Promise.resolve(true),
  };
}
