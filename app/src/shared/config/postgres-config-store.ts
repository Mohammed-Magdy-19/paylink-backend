import { Pool } from 'pg';
import type { ConfigEntry, ConfigStore } from './config-store';
import type { ConfigValueType } from './config-keys';

export class PostgresConfigStore implements ConfigStore {
  constructor(private readonly pool: Pool) {}

  async get(key: string): Promise<ConfigEntry | undefined> {
    const result = await this.pool.query<{
      key: string;
      value: string;
      valueType: string;
    }>(
      'SELECT key, value, value_type AS "valueType" FROM config_entry WHERE key = $1',
      [key],
    );
    const entry = result.rows[0];
    if (!entry) {
      return undefined;
    }

    return {
      key: entry.key,
      value: entry.value,
      valueType: parseValueType(entry.valueType),
    };
  }

  async set(
    key: string,
    value: string,
    valueType: ConfigValueType,
    updatedBy: string,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO config_entry (key, value, value_type, updated_at, updated_by)
       VALUES ($1, $2, $3, NOW(), $4)
       ON CONFLICT (key)
       DO UPDATE SET value = EXCLUDED.value,
                     value_type = EXCLUDED.value_type,
                     updated_at = EXCLUDED.updated_at,
                     updated_by = EXCLUDED.updated_by`,
      [key, value, valueType, updatedBy],
    );
  }
}

function parseValueType(value: string): ConfigValueType {
  switch (value) {
    case 'money':
    case 'integer':
    case 'duration':
    case 'rate':
    case 'promotion-date':
      return value;
    default:
      throw new Error(`Unknown configuration value type in database: ${value}`);
  }
}
