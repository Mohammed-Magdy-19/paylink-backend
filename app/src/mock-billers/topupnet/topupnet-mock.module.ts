import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { MockCoreModule } from '../mock-core.module';
import { FailureSwitchMiddleware } from '../switches/failure-switch.middleware';
import { TopUpNetCallbackService } from './topupnet-callback.service';
import { TopUpNetControlController } from './topupnet-control.controller';
import { TopUpNetController } from './topupnet.controller';
import { TopUpNetStore } from './topupnet.store';

@Module({
  imports: [MockCoreModule.forBiller('topupnet')],
  controllers: [TopUpNetController, TopUpNetControlController],
  providers: [TopUpNetStore, TopUpNetCallbackService],
})
export class TopUpNetMockModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(FailureSwitchMiddleware).forRoutes(TopUpNetController);
  }
}
