export type ConfigValueType =
  | 'money'
  | 'integer'
  | 'duration'
  | 'rate'
  | 'promotion-date'
  | 'string';

export interface ConfigKeyDefinition {
  key: string;
  type: ConfigValueType;
  min?: number | string;
  max?: number | string;
  unit?: 'seconds' | 'minutes' | 'hours';
  pairedKey?: string;
}

export const CONFIG_KEYS = [
  {
    key: 'payment.single.min',
    type: 'money',
    min: '0.00',
    max: '100000.00',
    pairedKey: 'payment.single.max',
  },
  {
    key: 'payment.single.max',
    type: 'money',
    min: '0.00',
    max: '100000.00',
    pairedKey: 'payment.single.min',
  },
  { key: 'payment.daily.basic', type: 'money', min: '0.00', max: '1000000.00' },
  {
    key: 'payment.daily.verified',
    type: 'money',
    min: '0.00',
    max: '1000000.00',
  },
  { key: 'fee.fixed', type: 'money', min: '0.00', max: '100000.00' },
  { key: 'fee.mobile.rate', type: 'rate', min: '0', max: '1' },
  { key: 'fee.mobile.minimum', type: 'money', min: '0.00', max: '100000.00' },
  { key: 'fee.internet.threshold', type: 'money', min: '0.00', max: '100000.00' },
  { key: 'fee.internet.low', type: 'money', min: '0.00', max: '100000.00' },
  { key: 'fee.internet.high', type: 'money', min: '0.00', max: '100000.00' },
  { key: 'commission.agent.rate', type: 'rate', min: '0', max: '1' },
  { key: 'velocity.max_attempts', type: 'integer', min: 1, max: 1000 },
  {
    key: 'velocity.window',
    type: 'duration',
    min: 1,
    max: 86400,
    unit: 'seconds',
  },
  {
    key: 'velocity.block',
    type: 'duration',
    min: 1,
    max: 604800,
    unit: 'seconds',
  },
  {
    key: 'biller.timeout',
    type: 'duration',
    min: 1,
    max: 3600,
    unit: 'seconds',
  },
  {
    key: 'biller.retry.first',
    type: 'duration',
    min: 1,
    max: 10080,
    unit: 'minutes',
  },
  {
    key: 'biller.retry.second',
    type: 'duration',
    min: 1,
    max: 10080,
    unit: 'minutes',
  },
  {
    key: 'biller.retry.third',
    type: 'duration',
    min: 1,
    max: 10080,
    unit: 'minutes',
  },
  { key: 'notification.retries', type: 'integer', min: 0, max: 1000 },
  {
    key: 'idempotency.ttl',
    type: 'duration',
    min: 1,
    max: 8760,
    unit: 'hours',
  },
  { key: 'promotion.start_date', type: 'promotion-date' },
  { key: 'promotion.end_date', type: 'promotion-date' },
  { key: 'promotion.biller_code', type: 'string' },
] as const satisfies readonly ConfigKeyDefinition[];

export type ConfigKey = (typeof CONFIG_KEYS)[number]['key'];
export type ConfigKeyOfType<Type extends ConfigValueType> = Extract<
  (typeof CONFIG_KEYS)[number],
  { type: Type }
>['key'];
