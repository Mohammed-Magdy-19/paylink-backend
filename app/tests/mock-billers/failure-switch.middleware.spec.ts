import {
  Controller,
  Get,
  MiddlewareConsumer,
  Module,
  NestModule,
} from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { FailureSwitchMiddleware, MockCoreModule } from '../../src/mock-billers';
import { createMockApp } from './test-app';

@Controller('probe')
class ProbeController {
  @Get()
  probe(): { reached: boolean } {
    return { reached: true };
  }
}

@Module({
  imports: [MockCoreModule.forBiller('electroco', {})],
  controllers: [ProbeController],
})
class ProbeModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(FailureSwitchMiddleware).forRoutes(ProbeController);
  }
}

describe('FailureSwitchMiddleware', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createMockApp(ProbeModule);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await request(app.getHttpServer()).delete('/_control/switches');
  });

  it('test_mock_normal_mode_passes_the_request_through', async () => {
    await request(app.getHttpServer())
      .get('/probe')
      .expect(200)
      .expect({ reached: true });
  });

  it('test_mock_delay_switch_slows_the_response', async () => {
    await request(app.getHttpServer())
      .put('/_control/switches')
      .send({ delayMs: 300 });

    const startedAt = Date.now();
    await request(app.getHttpServer()).get('/probe').expect(200);

    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(290);
  });

  it('test_mock_down_mode_answers_503_without_reaching_the_controller', async () => {
    await request(app.getHttpServer())
      .put('/_control/switches')
      .send({ mode: 'DOWN' });

    await request(app.getHttpServer())
      .get('/probe')
      .expect(503)
      .expect({ errorCode: 'MOCK_BILLER_DOWN', biller: 'electroco' });
  });

  it('test_mock_down_mode_does_not_wait_for_the_delay', async () => {
    await request(app.getHttpServer())
      .put('/_control/switches')
      .send({ mode: 'DOWN', delayMs: 800 });

    const startedAt = Date.now();
    await request(app.getHttpServer()).get('/probe').expect(503);

    expect(Date.now() - startedAt).toBeLessThan(400);
  });

  it('test_mock_error_mode_is_left_to_the_biller_controller', async () => {
    await request(app.getHttpServer())
      .put('/_control/switches')
      .send({ mode: 'ERROR', errorCode: 'EL_ALREADY_PAID' });

    await request(app.getHttpServer()).get('/probe').expect(200);
  });
});
