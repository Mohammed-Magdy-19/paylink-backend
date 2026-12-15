import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { MockCoreModule } from '../mock-core.module';
import { FailureSwitchMiddleware } from '../switches/failure-switch.middleware';
import { AquaCoController } from './aquaco.controller';
import { AquaCoStore } from './aquaco.store';

@Module({
  imports: [MockCoreModule.forBiller('aquaco')],
  controllers: [AquaCoController],
  providers: [AquaCoStore],
})
export class AquaCoMockModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(FailureSwitchMiddleware).forRoutes(AquaCoController);
  }
}
