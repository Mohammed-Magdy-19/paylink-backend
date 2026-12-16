import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaService } from '../src/shared/db';
import { HealthController } from '../src/health.controller';

describe('GET /health', () => {
  let app: INestApplication;
  let queryRaw: jest.Mock;

  beforeAll(async () => {
    queryRaw = jest.fn().mockResolvedValue([{ '?column?': 1 }]);
    const mockPrisma = {
      $queryRaw: queryRaw,
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: PrismaService, useValue: mockPrisma }],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns 200 and { status: "ok" }', async () => {
    await request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('test_health_returns_503_when_database_down', async () => {
    queryRaw.mockRejectedValueOnce(new Error('database unavailable'));

    await request(app.getHttpServer())
      .get('/health')
      .expect(503)
      .expect({ status: 'error' });
  });

  it('GET /health/ready returns 200 when database is up', async () => {
    await request(app.getHttpServer())
      .get('/health/ready')
      .expect(200)
      .expect({ status: 'ready', db: 'up' });
  });

  it('test_ready_fails_when_database_down', async () => {
    queryRaw.mockRejectedValueOnce(new Error('database unavailable'));

    await request(app.getHttpServer())
      .get('/health/ready')
      .expect(503)
      .expect({ status: 'error', db: 'down' });
  });
});
