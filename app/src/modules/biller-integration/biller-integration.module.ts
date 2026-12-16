import { DynamicModule, Module } from '@nestjs/common';
import { RegistryBillerAdapterFactory } from './application/registry-biller-adapter-factory';
import { BillerAdapter } from './ports/biller-adapter.port';
import { BILLER_ADAPTER_FACTORY } from './ports/biller-adapter-factory.port';

// Wires the adapter factory. Adapters are passed in explicitly: the real,
// configuration-driven adapters arrive with C2b, and no configuration selects
// the fake (Q36). The module exports only the factory token.
@Module({})
export class BillerIntegrationModule {
  static register(adapters: readonly BillerAdapter[]): DynamicModule {
    // Built here so a duplicate or empty biller code fails when the module is
    // declared, before the application starts.
    const factory = new RegistryBillerAdapterFactory(adapters);
    return {
      module: BillerIntegrationModule,
      providers: [{ provide: BILLER_ADAPTER_FACTORY, useValue: factory }],
      exports: [BILLER_ADAPTER_FACTORY],
    };
  }
}
