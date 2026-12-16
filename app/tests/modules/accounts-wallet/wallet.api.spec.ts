import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createValidationPipe, Money } from '../../../src/shared';
import { WalletController } from '../../../src/modules/accounts-wallet/api/wallet.controller';
import { WalletService } from '../../../src/modules/accounts-wallet/application/wallet.service';

describe('Accounts and Wallet HTTP API', () => {
  let app: INestApplication;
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
      providers: [{ provide: WalletService, useValue: service }],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(createValidationPipe());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it.each([
    ['numeric amount', { amount: 350.5, method: 'card' }, 'amount', 'must be a decimal string'],
    ['too many decimals', { amount: '350.555', method: 'card' }, 'amount', 'at most 2 decimals'],
    ['negative amount', { amount: '-5', method: 'card' }, 'amount', 'at most 2 decimals'],
    ['extra field', { amount: '5.00', method: 'card', extra: true }, 'extra', 'should not exist'],
    ['bad method', { amount: '5.00', method: 'cash' }, 'method', 'one of the following values'],
  ])('test_topup_dto_rejects_%s_with_422_envelope', async (_label, payload, field, message) => {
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
    const response = await request(app.getHttpServer())
      .post('/accounts/account-1/wallet/top-ups')
      .send({ amount: '5.00', method: 'card' })
      .expect(201);

    expect(response.body).toEqual({ available: '352.50', held: '0.00' });
  });

  it('test_wallet_balance_returns_money_as_strings', async () => {
    const response = await request(app.getHttpServer())
      .get('/accounts/account-1/wallet')
      .expect(200);

    expect(response.body).toEqual({ available: '352.50', held: '0.00' });
    expect(typeof response.body.available).toBe('string');
    expect(typeof response.body.held).toBe('string');
  });
});
