import { Controller, Get, INestApplication, UseGuards } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  CurrentUser,
  GatewayIdentity,
  Roles,
  RolesGuard,
  createGatewayIdentityMiddleware,
  signGatewayToken,
} from '../../../src/shared';

@Controller('gateway-middleware-probe')
@UseGuards(RolesGuard)
class GatewayMiddlewareProbeController {
  @Get('customer')
  @Roles('customer')
  customerOnly(@CurrentUser() user: GatewayIdentity): GatewayIdentity {
    return user;
  }
}

describe('createGatewayIdentityMiddleware', () => {
  const secret = 'test-gateway-secret';
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [GatewayMiddlewareProbeController],
      providers: [RolesGuard],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use(createGatewayIdentityMiddleware(secret));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('populates request.user from a valid signed Bearer token', async () => {
    const token = signGatewayToken(
      { accountId: 'acc-123', role: 'customer' },
      secret,
    );

    const res = await request(app.getHttpServer())
      .get('/gateway-middleware-probe/customer')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body).toEqual({ accountId: 'acc-123', role: 'customer' });
  });

  it('rejects requests with invalid signature or raw role headers (401)', async () => {
    await request(app.getHttpServer())
      .get('/gateway-middleware-probe/customer')
      .set('Authorization', 'Bearer invalid.token')
      .expect(401);

    await request(app.getHttpServer())
      .get('/gateway-middleware-probe/customer')
      .set('x-account-id', 'acc-123')
      .set('x-account-role', 'customer')
      .expect(401);
  });
});
