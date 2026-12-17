export interface RollingDeployOptions {
  newTag: string;
  prevTag: string;
  healthUrls: string[];
  timeoutMs?: number;
  pollIntervalMs?: number;
  deployTag: (tag: string) => Promise<void>;
  checkHealth: (urls: string[]) => Promise<boolean>;
  log?: (message: string) => void;
}

export interface RollingDeployResult {
  ok: boolean;
  activeTag: string;
  rolledBack: boolean;
}

export function runRollingDeploy(
  options: RollingDeployOptions,
): Promise<RollingDeployResult>;
