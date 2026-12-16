import { PrismaService } from '../db';
import type { ConfigEntry, ConfigStore } from './config-store';
import type { ConfigValueType } from './config-keys';

export class PostgresConfigStore implements ConfigStore {
  constructor(private readonly prisma: PrismaService) {}

  async get(key: string): Promise<ConfigEntry | undefined> {
    const entry = await this.prisma.configEntry.findUnique({
      where: { key },
      select: { key: true, value: true, valueType: true },
    });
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
    await this.prisma.configEntry.upsert({
      where: { key },
      create: { key, value, valueType, updatedBy },
      update: { value, valueType, updatedAt: new Date(), updatedBy },
    });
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
