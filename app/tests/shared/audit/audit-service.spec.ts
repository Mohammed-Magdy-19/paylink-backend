import { AuditService } from '../../../src/shared/db';
import type {
  AuditLogRecord,
  AuditRepository,
} from '../../../src/shared/db';

describe('AuditService', () => {
  it('returns read-only audit history for a related reference', async () => {
    const record: AuditLogRecord = {
      actorId: 'actor-1',
      actorRole: 'support',
      action: 'ACCOUNT_BLOCKED',
      entityType: 'account',
      entityId: 'account-1',
      reason: 'Fraud review',
      relatedReference: 'account-1',
      beforeValue: 'ACTIVE',
      afterValue: 'BLOCKED',
      createdAt: '2026-12-17T00:00:00.000Z',
    };
    const repository: AuditRepository = {
      append: async () => undefined,
      findByRelatedReference: async (relatedReference) => {
        expect(relatedReference).toBe('account-1');
        return [record];
      },
    };
    const service = new AuditService(repository);

    await expect(service.findByRelatedReference('account-1')).resolves.toEqual([
      record,
    ]);
  });
});
