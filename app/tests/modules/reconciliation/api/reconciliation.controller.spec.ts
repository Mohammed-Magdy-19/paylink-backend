import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  RECONCILIATION_REPORT_SERVICE,
  ReconciliationController,
} from '../../../../src/modules/reconciliation';
import {
  PaymentNotFoundError,
  SupportPaymentsController,
  SupportPaymentsService,
} from '@modules/payment-processing';
import { RolesGuard } from '../../../../src/shared';

describe('ReconciliationController (A7 report access)', () => {
  let app: INestApplication;
  let identity: { accountId: string; role: string } | undefined;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ReconciliationController, SupportPaymentsController],
      providers: [
        RolesGuard,
        {
          provide: SupportPaymentsService,
          useValue: {
            searchByReference: jest.fn(async (reference: string) => {
              throw new PaymentNotFoundError(reference);
            }),
            requestRefund: jest.fn(),
            approveRefund: jest.fn(),
            rejectRefund: jest.fn(),
          },
        },
        {
          provide: RECONCILIATION_REPORT_SERVICE,
          useValue: {
            getReport: jest.fn(async (fileId: string) => ({
              settlementFileId: fileId,
              items: [],
              quarantined: [],
            })),
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use((req: { user?: unknown }, _res: unknown, next: () => void) => {
      req.user = identity;
      next();
    });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    identity = { accountId: 'support-1', role: 'support' };
  });

  it('exposes only the support reconciliation report route and does not shadow support payments routes', async () => {
    const response = await request(app.getHttpServer())
      .get('/support/reconciliation/b3cf74ac-ef0e-4e51-95bd-35414cf045da')
      .expect(200);

    expect(response.body.settlementFileId).toBe(
      'b3cf74ac-ef0e-4e51-95bd-35414cf045da',
    );
    await request(app.getHttpServer())
      .get('/support/payments/PAY-NOT-FOUND')
      .expect(404);
  });

  it.each([
    ['customer', 403],
    ['agent', 403],
    ['admin', 200],
    ['support', 200],
  ] as const)(
    'restricts the reconciliation report to support/admin (role %s)',
    async (role, status) => {
      identity = { accountId: 'actor-1', role };
      await request(app.getHttpServer())
        .get('/support/reconciliation/b3cf74ac-ef0e-4e51-95bd-35414cf045da')
        .expect(status);
    },
  );

  it('normalizes gateway role casing before applying reconciliation RBAC', async () => {
    identity = { accountId: 'actor-1', role: 'ADMIN' };

    await request(app.getHttpServer())
      .get('/support/reconciliation/b3cf74ac-ef0e-4e51-95bd-35414cf045da')
      .expect(200);
  });

  it('rejects malformed settlement file ids at the route boundary', async () => {
    await request(app.getHttpServer())
      .get('/support/reconciliation/not-a-uuid')
      .expect(400);
  });
});
