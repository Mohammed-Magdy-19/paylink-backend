import type { ConfigEntry, ConfigStore } from './config-store';
import type { ConfigValueType } from './config-keys';

export class InMemoryConfigStore implements ConfigStore {
  private readonly entries = new Map<string, ConfigEntry>();

  constructor(entries: readonly ConfigEntry[] = []) {
    for (const entry of entries) {
      this.entries.set(entry.key, { ...entry });
    }
  }

  async get(key: string): Promise<ConfigEntry | undefined> {
    const entry = this.entries.get(key);
    return entry ? { ...entry } : undefined;
  }

  async set(
    key: string,
    value: string,
    valueType: ConfigValueType,
    updatedBy: string,
  ): Promise<void> {
    void updatedBy;
    this.entries.set(key, { key, value, valueType });
  }
}
