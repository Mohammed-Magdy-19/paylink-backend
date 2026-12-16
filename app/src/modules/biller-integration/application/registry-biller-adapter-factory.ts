import { BillerCode } from '../domain/biller.model';
import { BillerAdapter } from '../ports/biller-adapter.port';
import { BillerAdapterFactory } from '../ports/biller-adapter-factory.port';

// Stub for the red stage of C2a: the tests fail until the green commit.
export class RegistryBillerAdapterFactory implements BillerAdapterFactory {
  constructor(adapters: readonly BillerAdapter[]) {
    void adapters;
  }

  resolve(billerCode: BillerCode): BillerAdapter {
    void billerCode;
    throw new Error('not implemented');
  }
}
