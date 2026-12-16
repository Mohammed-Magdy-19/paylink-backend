import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import {
  createValidationPipe,
  GatewayIdentity,
  Money,
  RolesGuard,
} from '../../../src/shared';
import { WalletController } from '../../../src/modules/accounts-wallet/api/wallet.controller';
import { WalletService } from '../../../src/modules/accounts-wallet/application/wallet.service';

interface TestRequest extends Request {
  user?: GatewayIdentity;
}

describe('Accounts and Wallet HTTP API', () => {
  let app: INestApplication;
  let simulatedIdentity: GatewayIdentity | undefined;
  const service = {
    topUp: jest.fn().mockResolvedValue({
      available: Money.fromString('352.50'),
      held: Money.zero(),
    }),
    getBalance: jest.fn().mockResolvedValue({
      available: Money.fromString('352.50'),
      held: Money.zero(),
    }),
    getHistory: jest.fn().mockResolvedValue([]),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [WalletController],
      providers: [
        RolesGuard,
        { provide: WalletService, useValue: service },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.use((req: TestRequest, _res: Response, next: NextFunction) => {
      if (simulatedIdentity) {
        req.user = simulatedIdentity;
      }
      next();
    });
    app.useGlobalPipes(createValidationPipe());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    simulatedIdentity = undefined;
    jest.clearAllMocks();
  });

  it.each([
    ['numeric amount', { amount: 350.5, method: 'card' }, 'amount', 'must be a decimal string'],
    ['too many decimals', { amount: '350.555', method: 'card' }, 'amount', 'at most 2 decimals'],
    ['negative amount', { amount: '-5', method: 'card' }, 'amount', 'at most 2 decimals'],
    ['extra field', { amount: '5.00', method: 'card', extra: true }, 'extra', 'should not exist'],
    ['bad method', { amount: '5.00', method: 'cash' }, 'method', 'one of the following values'],
  ])('test_topup_dto_rejects_%s_with_422_envelope', async (_label, payload, field, message) => {
    simulatedIdentity = { accountId: 'account-1', role: 'customer' };
    const response = await request(app.getHttpServer())
      .post('/accounts/account-1/wallet/top-ups')
      .send(payload)
      .expect(422);

    expect(response.body).toMatchObject({
      statusCode: 422,
      message: 'Validation failed',
    });
    expect(response.body.errors).toHaveProperty(field);
    expect(response.body.errors[field].join(' ')).toContain(message);
  });

  it('test_topup_dto_accepts_a_valid_money_string_and_method', async () => {
    simulatedIdentity = { accountId: 'account-1', role: 'customer' };
    const response = await request(app.getHttpServer())
      .post('/accounts/account-1/wallet/top-ups')
      .send({ amount: '5.00', method: 'card' })
      .expect(201);

    expect(response.body).toEqual({ available: '352.50', held: '0.00' });
  });

  it('test_wallet_balance_returns_money_as_strings', async () => {
    simulatedIdentity = { accountId: 'account-1', role: 'customer' };
    const response = await request(app.getHttpServer())
      .get('/accounts/account-1/wallet')
      .expect(200);

    expect(response.body).toEqual({ available: '352.50', held: '0.00' });
    expect(typeof response.body.available).toBe('string');
    expect(typeof response.body.held).toBe('string');
  });

  it('test_wallet_routes_require_gateway_identity_and_reject_header_spoofing', async () => {
    await request(app.getHttpServer())
      .get('/accounts/account-1/wallet')
      .set('x-account-id', 'account-1')
      .set('x-account-role', 'customer')
      .expect(401);
  });

  it('test_customer_can_only_access_their_own_wallet', async () => {
    simulatedIdentity = { accountId: 'account-1', role: 'customer' };
    await request(app.getHttpServer())
      .get('/accounts/account-2/wallet')
      .expect(403);
  });

  it('test_agent_cash_topup_uses_authenticated_agent_identity', async () => {
    simulatedIdentity = { accountId: 'agent-1', role: 'agent' };

    await request(app.getHttpServer())
      .post('/accounts/customer-1/wallet/top-ups')
      .set('x-agent-account-id', 'attacker')
      .send({ amount: '5.00', method: 'agent_cash' })
      .expect(201);

    expect(service.topUp).toHaveBeenCalledWith(
      'customer-1',
      expect.objectContaining({
        actorId: 'agent-1',
        actorRole: 'agent',
        agentAccountId: 'agent-1',
      }),
    );
  });

  it('test_customer_cannot_claim_agent_cash_topup', async () => {
    simulatedIdentity = { accountId: 'customer-1', role: 'customer' };

    await request(app.getHttpServer())
      .post('/accounts/customer-1/wallet/top-ups')
      .set('x-agent-account-id', 'agent-1')
      .send({ amount: '5.00', method: 'agent_cash' })
      .expect(403);
    expect(service.topUp).not.toHaveBeenCalled();
  });
});
