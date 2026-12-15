import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { MockCoreModule } from '../mock-core.module';
import { FailureSwitchMiddleware } from '../switches/failure-switch.middleware';
import { ElectroCoController } from './electroco.controller';
import { ElectroCoStore } from './electroco.store';

@Module({
  imports: [MockCoreModule.forBiller('electroco')],
  controllers: [ElectroCoController],
  providers: [ElectroCoStore],
})
export class ElectroCoMockModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(FailureSwitchMiddleware).forRoutes(ElectroCoController);
  }
}
