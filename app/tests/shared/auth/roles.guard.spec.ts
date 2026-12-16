import {
  Controller,
  Get,
  INestApplication,
  UseGuards,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import {
  CurrentUser,
  GatewayIdentity,
  Roles,
  RolesGuard,
} from '../../../src/shared';

interface TestRequest extends Request {
  user?: GatewayIdentity;
}

@Controller('roles-probe')
@UseGuards(RolesGuard)
class RolesProbeController {
  @Get('all')
  @Roles('customer', 'agent', 'admin', 'support')
  allRoles(@CurrentUser() identity: GatewayIdentity): GatewayIdentity {
    return identity;
  }

  @Get('admin')
  @Roles('admin', 'support')
  adminRoles(@CurrentUser() identity: GatewayIdentity): GatewayIdentity {
    return identity;
  }

  @Get('customer')
  @Roles('customer')
  customerRole(@CurrentUser() identity: GatewayIdentity): GatewayIdentity {
    return identity;
  }

  @Get('agent')
  @Roles('agent')
  agentRole(@CurrentUser() identity: GatewayIdentity): GatewayIdentity {
    return identity;
  }
}

describe('Gateway Offloading RolesGuard', () => {
  let app: INestApplication;
  let simulatedIdentity: GatewayIdentity | undefined;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [RolesProbeController],
      providers: [RolesGuard],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use(
      (
        req: TestRequest,
        _res: Response,
        next: NextFunction,
      ) => {
        if (simulatedIdentity) {
          req.user = simulatedIdentity;
        }
        next();
      },
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    simulatedIdentity = undefined;
  });

  it.each(['customer', 'agent', 'admin', 'support'] as const)(
    'test_allows_%s_on_an_endpoint_permitting_all_roles',
    async (role) => {
      simulatedIdentity = { accountId: 'account-1', role };

      const response = await request(app.getHttpServer())
        .get('/roles-probe/all')
        .expect(200);

      expect(response.body).toMatchObject({ accountId: 'account-1', role });
    },
  );

  it.each([
    ['customer', 403],
    ['agent', 403],
    ['admin', 200],
    ['support', 200],
  ] as const)(
    'test_admin_endpoints_authorize_%s_with_expected_status',
    async (role, status) => {
      simulatedIdentity = { accountId: 'account-1', role };
      await request(app.getHttpServer()).get('/roles-probe/admin').expect(status);
    },
  );

  it.each([
    ['customer', '/roles-probe/customer', 200],
    ['agent', '/roles-probe/customer', 403],
    ['admin', '/roles-probe/customer', 403],
    ['support', '/roles-probe/customer', 403],
    ['customer', '/roles-probe/agent', 403],
    ['agent', '/roles-probe/agent', 200],
    ['admin', '/roles-probe/agent', 403],
    ['support', '/roles-probe/agent', 403],
  ] as const)(
    'test_role_%s_is_checked_against_%s',
    async (role, endpoint, status) => {
      simulatedIdentity = { accountId: 'account-1', role };
      await request(app.getHttpServer()).get(endpoint).expect(status);
    },
  );

  it('test_missing_gateway_identity_returns_401', async () => {
    await request(app.getHttpServer()).get('/roles-probe/admin').expect(401);
  });

  it('test_client_supplied_role_header_is_not_a_gateway_identity', async () => {
    await request(app.getHttpServer())
      .get('/roles-probe/admin')
      .set('x-account-id', 'account-1')
      .set('x-account-role', 'admin')
      .expect(401);
  });

  it('test_gateway_role_claims_are_normalized', async () => {
    simulatedIdentity = { accountId: 'account-1', role: 'ADMIN' };

    const response = await request(app.getHttpServer())
      .get('/roles-probe/admin')
      .expect(200);

    expect(response.body.role).toBe('admin');
  });
});
