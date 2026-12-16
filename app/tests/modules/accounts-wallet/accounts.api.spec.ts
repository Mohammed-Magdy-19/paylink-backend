import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import {
  createValidationPipe,
  GatewayIdentity,
  RolesGuard,
} from '../../../src/shared';
import {
  AccountsController,
  AccountsService,
} from '../../../src/modules/accounts-wallet';

interface TestRequest extends Request {
  user?: GatewayIdentity;
}

const ACCOUNT_ID = 'e23ac122-5de0-4b48-a850-560fed3169aa';
const ACTOR_ID = '9721017a-18f5-4e16-b622-9e2ba6eef8b8';
const WALLET_ID = 'f02513a5-79b9-4c0f-b89f-e73d38e4dd02';

function accountResponse() {
  return {
    id: ACCOUNT_ID,
    walletId: WALLET_ID,
    phoneNumber: '01012345678',
    name: 'Test Customer',
    role: 'customer',
    verificationLevel: 'BASIC',
    status: 'ACTIVE',
    createdAt: '2026-12-16T10:00:00.000Z',
  };
}

describe('Accounts HTTP API', () => {
  let app: INestApplication;
  let simulatedIdentity: GatewayIdentity | undefined;
  const service = {
    registerCustomer: jest.fn().mockResolvedValue(accountResponse()),
    upgrade: jest.fn().mockResolvedValue({
      ...accountResponse(),
      verificationLevel: 'VERIFIED',
    }),
    block: jest.fn().mockResolvedValue({
      ...accountResponse(),
      status: 'BLOCKED',
    }),
    unblock: jest.fn().mockResolvedValue(accountResponse()),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AccountsController],
      providers: [
        RolesGuard,
        { provide: AccountsService, useValue: service },
      ],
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
    app.useGlobalPipes(createValidationPipe());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    simulatedIdentity = undefined;
    jest.clearAllMocks();
    service.registerCustomer.mockResolvedValue(accountResponse());
    service.upgrade.mockResolvedValue({
      ...accountResponse(),
      verificationLevel: 'VERIFIED',
    });
    service.block.mockResolvedValue({
      ...accountResponse(),
      status: 'BLOCKED',
    });
    service.unblock.mockResolvedValue(accountResponse());
  });

  it('test_register_customer_accepts_valid_input_and_returns_basic_account', async () => {
    const response = await request(app.getHttpServer())
      .post('/accounts')
      .send({ name: '  Test Customer ', phoneNumber: '01012345678' })
      .expect(201);

    expect(response.body).toMatchObject({
      id: ACCOUNT_ID,
      walletId: WALLET_ID,
      role: 'customer',
      verificationLevel: 'BASIC',
      status: 'ACTIVE',
    });
    expect(service.registerCustomer).toHaveBeenCalledWith({
      name: 'Test Customer',
      phoneNumber: '01012345678',
    });
  });

  it.each([
    ['invalid phone', { name: 'Test', phoneNumber: '0111234567' }, 'phoneNumber'],
    ['number phone', { name: 'Test', phoneNumber: 1012345678 }, 'phoneNumber'],
    ['blank name', { name: '   ', phoneNumber: '01012345678' }, 'name'],
    [
      'unknown property',
      { name: 'Test', phoneNumber: '01012345678', role: 'admin' },
      'role',
    ],
  ])('test_register_dto_rejects_%s_with_422', async (_label, payload, field) => {
    const response = await request(app.getHttpServer())
      .post('/accounts')
      .send(payload)
      .expect(422);

    expect(response.body).toMatchObject({
      statusCode: 422,
      message: 'Validation failed',
    });
    expect(response.body.errors).toHaveProperty(field);
    expect(service.registerCustomer).not.toHaveBeenCalled();
  });

  it.each([
    ['admin', 200],
    ['support', 200],
    ['customer', 403],
    ['agent', 403],
  ] as const)(
    'test_upgrade_endpoint_authorizes_%s',
    async (role, status) => {
      simulatedIdentity = { accountId: ACTOR_ID, role };

      const response = await request(app.getHttpServer())
        .patch(`/accounts/${ACCOUNT_ID}/upgrade`)
        .send({ reason: 'Identity documents approved' })
        .expect(status);

      if (status === 200) {
        expect(response.body.verificationLevel).toBe('VERIFIED');
        expect(service.upgrade).toHaveBeenCalledWith(
          ACCOUNT_ID,
          ACTOR_ID,
          'Identity documents approved',
          role,
        );
      }
    },
  );

  it('test_upgrade_endpoint_requires_authenticated_gateway_identity', async () => {
    await request(app.getHttpServer())
      .patch(`/accounts/${ACCOUNT_ID}/upgrade`)
      .send({ reason: 'Identity documents approved' })
      .expect(401);
  });

  it.each(['block', 'unblock'] as const)(
    'test_%s_endpoint_is_limited_to_admin_and_support',
    async (action) => {
      simulatedIdentity = { accountId: ACTOR_ID, role: 'customer' };
      await request(app.getHttpServer())
        .patch(`/accounts/${ACCOUNT_ID}/${action}`)
        .send({ reason: 'Support review' })
        .expect(403);

      simulatedIdentity = { accountId: ACTOR_ID, role: 'support' };
      await request(app.getHttpServer())
        .patch(`/accounts/${ACCOUNT_ID}/${action}`)
        .send({ reason: 'Support review' })
        .expect(200);
    },
  );

  it('test_block_and_unblock_require_a_reason', async () => {
    simulatedIdentity = { accountId: ACTOR_ID, role: 'admin' };

    await request(app.getHttpServer())
      .patch(`/accounts/${ACCOUNT_ID}/block`)
      .send({})
      .expect(422);
    await request(app.getHttpServer())
      .patch(`/accounts/${ACCOUNT_ID}/unblock`)
      .send({ reason: '' })
      .expect(422);

    expect(service.block).not.toHaveBeenCalled();
    expect(service.unblock).not.toHaveBeenCalled();
  });
});
