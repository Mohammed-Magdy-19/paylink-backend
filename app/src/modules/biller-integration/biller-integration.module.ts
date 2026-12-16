import { DynamicModule, Module } from '@nestjs/common';
import { BillerAdapter } from './ports/biller-adapter.port';

// Stub for the red stage of C2a: the tests fail until the green commit.
@Module({})
export class BillerIntegrationModule {
  static register(adapters: readonly BillerAdapter[]): DynamicModule {
    void adapters;
    throw new Error('not implemented');
  }
}
