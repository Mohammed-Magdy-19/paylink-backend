import { Pool } from 'pg';
import { ConfigEntry, ConfigStore } from './config-store';
import { ConfigValueType } from './config-keys';

export class PostgresConfigStore implements ConfigStore {
  constructor(_pool: Pool) {}

  async get(_key: string): Promise<ConfigEntry | undefined> {
    throw new Error('not implemented');
  }

  async set(
    _key: string,
    _value: string,
    _valueType: ConfigValueType,
    _updatedBy: string,
  ): Promise<void> {
    throw new Error('not implemented');
  }
}
