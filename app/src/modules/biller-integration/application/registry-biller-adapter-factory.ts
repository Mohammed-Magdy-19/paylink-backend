import { ErrorCode } from '../../../shared/errors/error-code';
import { BillerError } from '../domain/biller-error';
import { BillerCode } from '../domain/biller.model';
import { BillerAdapter } from '../ports/biller-adapter.port';
import { BillerAdapterFactory } from '../ports/biller-adapter-factory.port';

// Resolves a biller code to its adapter. The set of adapters is fixed at
// construction: a new biller is one more adapter plus configuration, with no
// change here (US-29, NFR-4).
export class RegistryBillerAdapterFactory implements BillerAdapterFactory {
  private readonly adapters = new Map<BillerCode, BillerAdapter>();

  constructor(adapters: readonly BillerAdapter[]) {
    for (const adapter of adapters) {
      const code = adapter.billerCode;
      if (code.trim() === '') {
        throw new Error('A biller adapter must have a non-empty biller code');
      }
      if (this.adapters.has(code)) {
        throw new Error(`Duplicate biller adapter for code ${code}`);
      }
      this.adapters.set(code, adapter);
    }
  }

  resolve(billerCode: BillerCode): BillerAdapter {
    const adapter = this.adapters.get(billerCode);
    if (adapter === undefined) {
      throw new BillerError(ErrorCode.BILLER_UNAVAILABLE, {
        billerCode,
        operation: 'resolve',
      });
    }
    return adapter;
  }
}
