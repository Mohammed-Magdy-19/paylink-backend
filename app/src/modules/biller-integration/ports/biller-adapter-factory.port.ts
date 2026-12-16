import { BillerCode } from '../domain/biller.model';
import { BillerAdapter } from './biller-adapter.port';

// Injection token for the factory. A Symbol keeps this file free of framework
// imports; NestJS accepts a Symbol as a provider token.
export const BILLER_ADAPTER_FACTORY = Symbol('BILLER_ADAPTER_FACTORY');

export interface BillerAdapterFactory {
  // Returns the adapter for a biller code. Throws BillerError
  // BILLER_UNAVAILABLE (operation 'resolve') for a code that is not registered.
  resolve(billerCode: BillerCode): BillerAdapter;
}
