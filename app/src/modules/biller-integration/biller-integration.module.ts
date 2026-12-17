import { DynamicModule, Module } from '@nestjs/common';
import { BillerIntegrationConfig } from './application/biller-integration-config';
import { RegistryBillerAdapterFactory } from './application/registry-biller-adapter-factory';
import { BillerAdapter } from './ports/biller-adapter.port';
import { BILLER_ADAPTER_FACTORY } from './ports/biller-adapter-factory.port';

// Wires the adapter factory. Adapters are passed in explicitly: the real,
// configuration-driven adapters arrive with C2b, and no configuration selects
// the fake (Q40). The module exports only the factory token.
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

  // The real adapters of the billers named in the configuration (Q46).
  static registerFromConfig(config: BillerIntegrationConfig): DynamicModule {
    throw new Error(`not implemented: ${config.billers.length}`);
  }

  static registerFromEnv(env: NodeJS.ProcessEnv = process.env): DynamicModule {
    throw new Error(`not implemented: ${Object.keys(env).length}`);
  }
}
