'use strict';

const { execSync } = require('node:child_process');

async function runRollingDeploy(options) {
  const {
    newTag,
    prevTag,
    healthUrls,
    timeoutMs = 30000,
    pollIntervalMs = 2000,
    deployTag,
    checkHealth,
    log = console.log,
  } = options;

  log(`Deploying app image tag: ${newTag}`);
  await deployTag(newTag);

  const healthy = await waitForHealth(healthUrls, timeoutMs, pollIntervalMs, checkHealth);
  if (healthy) {
    log(`Health gate passed for ${newTag}`);
    return { ok: true, activeTag: newTag, rolledBack: false };
  }

  log(`Health gate failed for ${newTag}; rolling back to ${prevTag}`);
  await deployTag(prevTag);

  const recovered = await waitForHealth(healthUrls, timeoutMs, pollIntervalMs, checkHealth);
  if (!recovered) {
    throw new Error(`Rollback to ${prevTag} also failed health gate`);
  }

  log(`Rolled back cleanly to ${prevTag}`);
  return { ok: false, activeTag: prevTag, rolledBack: true };
}

async function waitForHealth(healthUrls, timeoutMs, pollIntervalMs, checkHealth) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    if (await checkHealth(healthUrls)) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }
  return false;
}

async function defaultCheckHealth(healthUrls) {
  for (const url of healthUrls) {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

async function defaultDeployTag(tag) {
  execSync('docker compose up -d --no-deps app', {
    stdio: 'inherit',
    env: { ...process.env, APP_IMAGE_TAG: tag },
  });
}

async function main() {
  const newTag = process.env.NEW_TAG || process.argv[2];
  const prevTag = process.env.PREV_TAG || process.argv[3] || 'rollback';
  const appPort = process.env.APP_PORT || '3000';
  const timeoutMs = Number(process.env.HEALTH_TIMEOUT_MS || '30000');

  if (!newTag) {
    console.error('Usage: NEW_TAG=<tag> PREV_TAG=<prev> node scripts/deploy.cjs');
    process.exit(2);
  }

  const result = await runRollingDeploy({
    newTag,
    prevTag,
    healthUrls: [
      `http://localhost:${appPort}/health`,
      `http://localhost:${appPort}/health/ready`,
    ],
    timeoutMs,
    deployTag: defaultDeployTag,
    checkHealth: defaultCheckHealth,
  });

  process.exit(result.ok ? 0 : 1);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}

module.exports = { runRollingDeploy };
