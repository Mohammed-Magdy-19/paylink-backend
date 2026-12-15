import type { ConfigValueType } from './config-keys';

export const CONFIG_STORE = Symbol('CONFIG_STORE');

export interface ConfigEntry {
  key: string;
  value: string;
  valueType: ConfigValueType;
}

export interface ConfigStore {
  get(key: string): Promise<ConfigEntry | undefined>;
  set(
    key: string,
    value: string,
    valueType: ConfigValueType,
    updatedBy: string,
  ): Promise<void>;
}
