import { runRollingDeploy } from '../../../scripts/deploy.mjs';

describe('Rolling deployment with health gate (D6)', () => {
  it('completes rollout when /health and /health/ready return 200', async () => {
    const deployedTags: string[] = [];
    const checkHealth = jest.fn().mockResolvedValue(true);

    const result = await runRollingDeploy({
      newTag: 'sha-new',
      prevTag: 'sha-prev',
      healthUrls: ['http://localhost:3000/health', 'http://localhost:3000/health/ready'],
      timeoutMs: 200,
      pollIntervalMs: 10,
      deployTag: async (tag: string) => {
        deployedTags.push(tag);
      },
      checkHealth,
    });

    expect(result).toEqual({
      ok: true,
      activeTag: 'sha-new',
      rolledBack: false,
    });
    expect(deployedTags).toEqual(['sha-new']);
  });

  it('test_deploy_rolls_back_when_health_fails', async () => {
    const deployedTags: string[] = [];
    const checkHealth = jest
      .fn()
      .mockImplementation(async () => deployedTags[deployedTags.length - 1] === 'sha-prev');

    const result = await runRollingDeploy({
      newTag: 'sha-bad',
      prevTag: 'sha-prev',
      healthUrls: ['http://localhost:3000/health', 'http://localhost:3000/health/ready'],
      timeoutMs: 100,
      pollIntervalMs: 10,
      deployTag: async (tag: string) => {
        deployedTags.push(tag);
      },
      checkHealth,
    });

    expect(result).toEqual({
      ok: false,
      activeTag: 'sha-prev',
      rolledBack: true,
    });
    expect(deployedTags).toEqual(['sha-bad', 'sha-prev']);
  });
});
