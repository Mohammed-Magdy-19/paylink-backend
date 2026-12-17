import { DynamicModule, Module } from '@nestjs/common';
import {
  BillerIntegrationConfig,
  loadBillerIntegrationConfig,
} from './application/biller-integration-config';
import { createBillerAdapters } from './application/create-biller-adapters';
import { RegistryBillerAdapterFactory } from './application/registry-biller-adapter-factory';
import { BillerAdapter } from './ports/biller-adapter.port';
import { BILLER_ADAPTER_FACTORY } from './ports/biller-adapter-factory.port';

// Wires the adapter factory. Adapters are passed in explicitly: registerFromConfig
// builds the real, configuration-driven adapters (C2b, Q46), and no configuration
// selects the fake (Q40). The module exports only the factory token.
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
    return BillerIntegrationModule.register(createBillerAdapters(config));
  }

  static registerFromEnv(env: NodeJS.ProcessEnv = process.env): DynamicModule {
    return BillerIntegrationModule.registerFromConfig(loadBillerIntegrationConfig(env));
  }
}
