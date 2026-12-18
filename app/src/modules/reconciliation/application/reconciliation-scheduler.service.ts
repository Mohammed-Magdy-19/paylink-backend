import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

export const RECONCILIATION_DEFAULT_SCHEDULE = Object.freeze({
  time: '02:00',
  timezone: 'UTC',
  cron: '0 2 * * *',
});

export interface ReconciliationSchedulerConfig {
  readonly enabled: boolean;
  readonly time: string;
  readonly timezone: string;
}

export function resolveReconciliationSchedulerConfig(
  environment: NodeJS.ProcessEnv = process.env,
): ReconciliationSchedulerConfig {
  const enabledValue = environment.RECONCILIATION_SCHEDULER_ENABLED;
  let enabled =
    environment.NODE_ENV !== 'test';
  if (enabledValue !== undefined) {
    if (enabledValue !== 'true' && enabledValue !== 'false') {
      throw new Error(
        'RECONCILIATION_SCHEDULER_ENABLED must be "true" or "false"',
      );
    }
    enabled = enabledValue === 'true';
  }

  const config = {
    enabled,
    time: environment.RECONCILIATION_SCHEDULE_TIME ?? RECONCILIATION_DEFAULT_SCHEDULE.time,
    timezone:
      environment.RECONCILIATION_TIMEZONE ??
      RECONCILIATION_DEFAULT_SCHEDULE.timezone,
  };
  validateScheduleConfig(config);
  return config;
}

export function getNextReconciliationRun(
  now: Date,
  config: Pick<ReconciliationSchedulerConfig, 'time' | 'timezone'>,
): Date {
  validateScheduleConfig({ ...config, enabled: false });
  const [targetHour, targetMinute] = config.time.split(':').map(Number);
  const firstMinute =
    Math.floor(now.getTime() / 60_000) * 60_000 + 60_000;
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: config.timezone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

  for (let offset = 0; offset < 60 * 48; offset += 1) {
    const candidate = new Date(firstMinute + offset * 60_000);
    const parts = formatter.formatToParts(candidate);
    const hour = Number(parts.find((part) => part.type === 'hour')?.value);
    const minute = Number(parts.find((part) => part.type === 'minute')?.value);
    if (hour === targetHour && minute === targetMinute) {
      return candidate;
    }
  }
  throw new Error(
    `Could not find the next reconciliation run for ${config.time} ${config.timezone}`,
  );
}

@Injectable()
export class ReconciliationSchedulerService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(ReconciliationSchedulerService.name);
  private timer: NodeJS.Timeout | undefined;
  private shuttingDown = false;

  constructor(
    private readonly runPipeline: () => Promise<unknown>,
    private readonly config: ReconciliationSchedulerConfig,
  ) {
    validateScheduleConfig(config);
  }

  onModuleInit(): void {
    if (this.config.enabled) {
      this.scheduleNext(new Date());
    }
  }

  async trigger(): Promise<void> {
    await this.runPipeline();
  }

  onModuleDestroy(): void {
    this.shuttingDown = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private scheduleNext(now: Date): void {
    const next = getNextReconciliationRun(now, this.config);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.runAndReschedule();
    }, next.getTime() - now.getTime());
    this.timer.unref?.();
  }

  private async runAndReschedule(): Promise<void> {
    try {
      await this.trigger();
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.stack ?? error.message : String(error);
      this.logger.error(`Scheduled reconciliation failed: ${detail}`);
    } finally {
      if (this.config.enabled && !this.shuttingDown) {
        this.scheduleNext(new Date());
      }
    }
  }
}

function validateScheduleConfig(
  config: Pick<ReconciliationSchedulerConfig, 'time' | 'timezone'> &
    Partial<Pick<ReconciliationSchedulerConfig, 'enabled'>>,
): void {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(config.time)) {
    throw new Error('Reconciliation schedule time must use HH:mm (24-hour) format');
  }
  if (config.enabled !== undefined && typeof config.enabled !== 'boolean') {
    throw new Error('Reconciliation scheduler enabled setting must be boolean');
  }
  new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone });
}
