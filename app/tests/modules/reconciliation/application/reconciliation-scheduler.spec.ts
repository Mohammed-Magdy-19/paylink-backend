import {
  RECONCILIATION_DEFAULT_SCHEDULE,
  ReconciliationSchedulerService,
  getNextReconciliationRun,
  resolveReconciliationSchedulerConfig,
} from '../../../../src/modules/reconciliation/application/reconciliation-scheduler.service';

describe('A7 reconciliation scheduler', () => {
  it('uses the configured default nightly time in UTC', () => {
    expect(RECONCILIATION_DEFAULT_SCHEDULE).toEqual({
      time: '02:00',
      timezone: 'UTC',
      cron: '0 2 * * *',
    });
  });

  it('computes the next configured wall-clock run in the configured time zone', () => {
    const now = new Date('2026-12-18T02:00:01.000Z');

    expect(
      getNextReconciliationRun(now, { time: '02:00', timezone: 'UTC' }),
    ).toEqual(new Date('2026-12-19T02:00:00.000Z'));
  });

  it('defaults the scheduler enabled outside tests and disabled in tests', () => {
    expect(resolveReconciliationSchedulerConfig({ NODE_ENV: 'production' })).toMatchObject({
      enabled: true,
      time: '02:00',
      timezone: 'UTC',
    });
    expect(resolveReconciliationSchedulerConfig({ NODE_ENV: 'test' })).toMatchObject({
      enabled: false,
      time: '02:00',
      timezone: 'UTC',
    });
  });

  it('defaults the scheduler disabled in tests and supports direct trigger calls', async () => {
    const runPipeline = jest.fn(async () => undefined);
    const scheduler = new ReconciliationSchedulerService(runPipeline, {
      enabled: false,
      time: '02:00',
      timezone: 'UTC',
    });

    scheduler.onModuleInit();
    await scheduler.trigger();
    scheduler.onModuleDestroy();

    expect(runPipeline).toHaveBeenCalledTimes(1);
  });

  it('clears the next-run timer on shutdown', () => {
    jest.useFakeTimers();
    try {
      const scheduler = new ReconciliationSchedulerService(
        jest.fn(async () => undefined),
        { enabled: true, time: '02:00', timezone: 'UTC' },
      );

      scheduler.onModuleInit();
      expect(jest.getTimerCount()).toBe(1);
      scheduler.onModuleDestroy();
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});
