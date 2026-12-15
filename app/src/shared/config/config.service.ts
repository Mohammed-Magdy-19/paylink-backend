import { ConfigKeyOfType } from './config-keys';
import { ConfigStore } from './config-store';
import { Money } from '../money/money';

export class ConfigService {
  constructor(_store: ConfigStore) {}

  async getMoney(_key: ConfigKeyOfType<'money'>): Promise<Money> {
    throw new Error('not implemented');
  }

  async getInteger(_key: ConfigKeyOfType<'integer'>): Promise<number> {
    throw new Error('not implemented');
  }

  async getDurationSeconds(
    _key: ConfigKeyOfType<'duration'>,
  ): Promise<number> {
    throw new Error('not implemented');
  }

  async getRate(_key: ConfigKeyOfType<'rate'>): Promise<string> {
    throw new Error('not implemented');
  }

  async getPromotionDate(
    _key: ConfigKeyOfType<'promotion-date'>,
  ): Promise<Date> {
    throw new Error('not implemented');
  }

  async set(
    _key: string,
    _value: string,
    _updatedBy: string,
  ): Promise<void> {
    throw new Error('not implemented');
  }
}
