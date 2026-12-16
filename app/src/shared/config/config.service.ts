import { Inject, Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import { CONFIG_KEYS } from './config-keys';
import type {
  ConfigKeyDefinition,
  ConfigKeyOfType,
  ConfigValueType,
} from './config-keys';
import { CONFIG_STORE } from './config-store';
import type { ConfigStore } from './config-store';
import { Money } from '../money/money';

const RATE_PATTERN = /^\d+(?:\.\d+)?$/;
const INTEGER_PATTERN = /^(?:0|[1-9]\d*)$/;
const PROMOTION_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SECONDS_PER_UNIT = {
  seconds: 1,
  minutes: 60,
  hours: 3600,
} as const;

@Injectable()
export class ConfigService {
  constructor(@Inject(CONFIG_STORE) private readonly store: ConfigStore) {}

  async getMoney(key: ConfigKeyOfType<'money'>): Promise<Money> {
    const { value } = await this.readValue(key, 'money');
    return Money.fromString(value);
  }

  async getInteger(key: ConfigKeyOfType<'integer'>): Promise<number> {
    const { value } = await this.readValue(key, 'integer');
    return Number(value);
  }

  async getDurationSeconds(
    key: ConfigKeyOfType<'duration'>,
  ): Promise<number> {
    const { definition, value } = await this.readValue(key, 'duration');
    if (!definition.unit) {
      throw new Error(`Duration configuration key has no unit: ${key}`);
    }

    const seconds = Number(value) * SECONDS_PER_UNIT[definition.unit];
    if (!Number.isSafeInteger(seconds)) {
      throw new RangeError(`Duration is outside the safe integer range: ${key}`);
    }

    return seconds;
  }

  async getRate(key: ConfigKeyOfType<'rate'>): Promise<string> {
    const { value } = await this.readValue(key, 'rate');
    return value;
  }

  async getPromotionDate(
    key: ConfigKeyOfType<'promotion-date'>,
  ): Promise<Date> {
    const { value } = await this.readValue(key, 'promotion-date');
    return parsePromotionDate(key, value);
  }

  async getString(key: ConfigKeyOfType<'string'>): Promise<string> {
    const { value } = await this.readValue(key, 'string');
    return value;
  }

  async set(
    key: string,
    value: string,
    updatedBy: string,
  ): Promise<void> {
    const definition = findDefinition(key);
    validateValue(definition, value);
    if (updatedBy.trim().length === 0) {
      throw new TypeError('Configuration updatedBy must not be empty');
    }

    await this.validatePairedValue(definition, value);
    await this.store.set(key, value, definition.type, updatedBy);
  }

  private async readValue(
    key: string,
    expectedType: ConfigValueType,
  ): Promise<{ definition: ConfigKeyDefinition; value: string }> {
    const definition = findDefinition(key);
    if (definition.type !== expectedType) {
      throw new TypeError(
        `Configuration key ${key} is ${definition.type}, not ${expectedType}`,
      );
    }

    const entry = await this.store.get(key);
    if (!entry) {
      throw new Error(`Missing configuration key: ${key}`);
    }
    if (entry.valueType !== definition.type) {
      throw new TypeError(
        `Configuration key ${key} has stored type ${entry.valueType}; expected ${definition.type}`,
      );
    }

    validateValue(definition, entry.value);
    return { definition, value: entry.value };
  }

  private async validatePairedValue(
    definition: ConfigKeyDefinition,
    value: string,
  ): Promise<void> {
    if (!definition.pairedKey) {
      return;
    }

    const paired = await this.readValue(definition.pairedKey, 'money');
    const [minimum, maximum] = definition.key.endsWith('.min')
      ? [value, paired.value]
      : [paired.value, value];
    if (Money.fromString(minimum).greaterThan(Money.fromString(maximum))) {
      throw new RangeError(
        `Configuration minimum ${minimum} must not exceed maximum ${maximum}`,
      );
    }
  }
}

function findDefinition(key: string): ConfigKeyDefinition {
  const definition = CONFIG_KEYS.find((candidate) => candidate.key === key);
  if (!definition) {
    throw new Error(`Unknown configuration key: ${key}`);
  }
  return definition;
}

function validateValue(definition: ConfigKeyDefinition, value: string): void {
  if (typeof value !== 'string') {
    throw new TypeError(`Configuration value must be a string: ${definition.key}`);
  }

  let numericValue: Decimal | undefined;
  switch (definition.type) {
    case 'money':
      Money.fromString(value);
      numericValue = new Decimal(value);
      break;
    case 'integer':
    case 'duration':
      if (!INTEGER_PATTERN.test(value) || !Number.isSafeInteger(Number(value))) {
        throw new TypeError(
          `Configuration value must be a non-negative safe integer: ${definition.key}`,
        );
      }
      numericValue = new Decimal(value);
      break;
    case 'rate':
      if (!RATE_PATTERN.test(value)) {
        throw new TypeError(
          `Configuration rate must be a non-negative decimal string: ${definition.key}`,
        );
      }
      numericValue = new Decimal(value);
      break;
    case 'promotion-date':
      parsePromotionDate(definition.key, value);
      break;
    case 'string':
      if (value.trim().length === 0) {
        throw new TypeError(
          `Configuration string value must not be empty: ${definition.key}`,
        );
      }
      break;
  }

  if (numericValue !== undefined) {
    assertInRange(definition, numericValue);
  }
}

function assertInRange(
  definition: ConfigKeyDefinition,
  value: Decimal,
): void {
  if (
    (definition.min !== undefined &&
      value.lessThan(String(definition.min))) ||
    (definition.max !== undefined && value.greaterThan(String(definition.max)))
  ) {
    throw new RangeError(
      `Configuration value for ${definition.key} is outside allowed range`,
    );
  }
}

function parsePromotionDate(key: string, value: string): Date {
  if (!PROMOTION_DATE_PATTERN.test(value)) {
    throw new TypeError(
      `Promotion date must use YYYY-MM-DD format: ${key}`,
    );
  }

  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new TypeError(`Invalid promotion date: ${key}`);
  }

  return date;
}
