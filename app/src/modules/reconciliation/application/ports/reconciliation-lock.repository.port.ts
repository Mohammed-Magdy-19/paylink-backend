export const RECONCILIATION_LOCK_REPOSITORY = Symbol(
  'RECONCILIATION_LOCK_REPOSITORY',
);

export interface ReconciliationLockResult<T> {
  readonly acquired: boolean;
  readonly value?: T;
}

export interface ReconciliationLockRepository {
  runWithAdvisoryLock<T>(
    work: () => Promise<T>,
  ): Promise<ReconciliationLockResult<T>>;
}
