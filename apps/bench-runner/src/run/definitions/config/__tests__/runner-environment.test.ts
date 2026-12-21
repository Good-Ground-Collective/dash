import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('runnerEnvironment', () => {
  it('reads the mailbox root from AGENTIC_STATE_DIR', async () => {
    vi.stubEnv('AGENTIC_STATE_DIR', '/state/mailbox');

    const { runnerEnvironment } =
      await import('#src/run/definitions/config/runner-environment.ts');

    expect(runnerEnvironment).toEqual({ mailboxRoot: '/state/mailbox' });
  });

  it.each(['', 'relative/path'])('refuses %j', async (value) => {
    vi.stubEnv('AGENTIC_STATE_DIR', value);

    await expect(
      import('#src/run/definitions/config/runner-environment.ts'),
    ).rejects.toThrow();
  });
});
