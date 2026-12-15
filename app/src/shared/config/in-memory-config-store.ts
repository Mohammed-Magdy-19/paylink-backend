import { ConfigEntry, ConfigStore } from './config-store';
import { ConfigValueType } from './config-keys';

export class InMemoryConfigStore implements ConfigStore {
  constructor(_entries: readonly ConfigEntry[] = []) {}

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
