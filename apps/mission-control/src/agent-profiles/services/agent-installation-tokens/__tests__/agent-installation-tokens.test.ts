import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InMemoryAgentGithubApps } from '#src/agent-profiles/__tests__/support/in-memory-agent-github-apps.ts';
import {
  heldAgentApp,
  SealedAgentApps,
} from '#src/agent-profiles/__tests__/support/sealed-agent-apps.ts';
import { StubGithubAppMinting } from '#src/agent-profiles/__tests__/support/stub-github-app-minting.ts';
import {
  AgentGithubAppNotConnectedError,
  AgentGithubAppRefusedError,
  AgentIdentityUnavailableError,
} from '#src/agent-profiles/errors.ts';
import type { SealedAgentAppKeyVault } from '#src/agent-profiles/services/agent-app-key-vault/agent-app-key-vault.ts';
import { CachedAgentInstallationTokens } from '#src/agent-profiles/services/agent-installation-tokens/agent-installation-tokens.ts';

const profile = {
  workspaceId: heldAgentApp.workspaceId,
  agentProfileId: heldAgentApp.agentProfileId,
};
const unopenable =
  'Mission Control can no longer open the App’s private key. Connect the App again.';

describe('CachedAgentInstallationTokens', () => {
  let apps: InMemoryAgentGithubApps;
  let vault: SealedAgentAppKeyVault;
  let github: StubGithubAppMinting;
  let tokens: CachedAgentInstallationTokens;
  beforeEach(async () => {
    apps = new InMemoryAgentGithubApps();
    vault = SealedAgentApps.vault(apps);
    github = new StubGithubAppMinting();
    tokens = new CachedAgentInstallationTokens({
      vault,
      apps,
      minting: github,
    });
    await vault.hold(heldAgentApp);
  });

  it('mints a token with the agent’s bot identity', async () => {
    await expect(tokens.mint(profile)).resolves.toEqual({
      token: 'ghs_1',
      expiresAt: '2030-01-01T01:00:00Z',
      slug: 'acme-agent',
      botLogin: 'acme-agent[bot]',
    });
  });

  it('keeps one minter per profile', async () => {
    await tokens.mint(profile);
    await tokens.mint(profile);

    expect(github.built).toHaveLength(1);
  });

  it.each([{ privateKey: 'second-key' }, { installationId: '43' }])(
    'builds a new minter after %o replaces the App',
    async (change) => {
      await tokens.mint(profile);
      await vault.hold({ ...heldAgentApp, ...change });

      await tokens.mint(profile);

      expect(github.built).toHaveLength(2);
      expect(github.built[1]).toMatchObject(change);
    },
  );

  it('mints nothing after a disconnect', async () => {
    await tokens.mint(profile);
    await vault.discard(profile);

    await expect(tokens.mint(profile)).rejects.toBeInstanceOf(
      AgentGithubAppNotConnectedError,
    );
  });

  it('mints nothing with a key that no longer opens', async () => {
    const rotated = new CachedAgentInstallationTokens({
      vault: SealedAgentApps.rotatedVault(apps),
      apps,
      minting: github,
    });

    await expect(rotated.mint(profile)).rejects.toBeInstanceOf(
      AgentGithubAppNotConnectedError,
    );
    expect(github.built).toEqual([]);
    expect((await vault.describe(profile))?.broken?.reason).toBe(unopenable);
  });
});

describe('CachedAgentInstallationTokens near a token’s expiry', () => {
  let apps: InMemoryAgentGithubApps;
  let github: StubGithubAppMinting;
  let tokens: CachedAgentInstallationTokens;
  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date('2030-01-01T00:00:00Z') });
    apps = new InMemoryAgentGithubApps();
    const vault = SealedAgentApps.vault(apps);
    github = new StubGithubAppMinting();
    tokens = new CachedAgentInstallationTokens({
      vault,
      apps,
      minting: github,
    });
    await vault.hold(heldAgentApp);
    await tokens.mint(profile);
    github.expiresAt = '2030-01-01T02:00:00Z';
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps a token with 15 minutes left', async () => {
    vi.setSystemTime(new Date('2030-01-01T00:45:00Z'));

    await expect(tokens.mint(profile)).resolves.toMatchObject({
      token: 'ghs_1',
      expiresAt: '2030-01-01T01:00:00Z',
    });
    expect(github.built).toHaveLength(1);
  });

  it('replaces a token with less than 15 minutes left, and keeps the new one', async () => {
    vi.setSystemTime(new Date('2030-01-01T00:45:00.001Z'));
    const fresh = { token: 'ghs_2', expiresAt: '2030-01-01T02:00:00Z' };

    await expect(tokens.mint(profile)).resolves.toMatchObject(fresh);
    await expect(tokens.mint(profile)).resolves.toMatchObject(fresh);
    expect(github.built).toHaveLength(2);
  });
});

describe('CachedAgentInstallationTokens when GitHub refuses or fails', () => {
  let apps: InMemoryAgentGithubApps;
  let vault: SealedAgentAppKeyVault;
  let github: StubGithubAppMinting;
  let tokens: CachedAgentInstallationTokens;
  beforeEach(async () => {
    apps = new InMemoryAgentGithubApps();
    vault = SealedAgentApps.vault(apps);
    github = new StubGithubAppMinting();
    tokens = new CachedAgentInstallationTokens({
      vault,
      apps,
      minting: github,
    });
    await vault.hold(heldAgentApp);
  });

  it.each([401, 404])(
    'marks the identity broken when GitHub answers %i',
    async (status) => {
      github.failure = StubGithubAppMinting.answering(status);

      await expect(tokens.mint(profile)).rejects.toBeInstanceOf(
        AgentGithubAppRefusedError,
      );

      const app = await vault.describe(profile);
      expect(app?.broken?.reason).toContain(String(status));
    },
  );

  it('clears a broken identity when the App is connected again', async () => {
    github.failure = StubGithubAppMinting.answering(401);
    await expect(tokens.mint(profile)).rejects.toThrow();
    github.failure = null;

    await vault.hold(heldAgentApp);

    await expect(tokens.mint(profile)).resolves.toMatchObject({
      token: 'ghs_1',
    });
    expect((await vault.describe(profile))?.broken).toBeNull();
  });

  it('leaves the identity whole when GitHub fails to answer', async () => {
    github.failure = StubGithubAppMinting.answering(500);

    await expect(tokens.mint(profile)).rejects.toThrow('GitHub answered 500');
    expect((await vault.describe(profile))?.broken).toBeNull();
  });

  it('mints nothing while identities are turned off', async () => {
    const off = new CachedAgentInstallationTokens({
      vault: null,
      apps,
      minting: github,
    });

    await expect(off.mint(profile)).rejects.toBeInstanceOf(
      AgentIdentityUnavailableError,
    );
  });
});

describe('CachedAgentInstallationTokens on a GitHub 403', () => {
  let apps: InMemoryAgentGithubApps;
  let vault: SealedAgentAppKeyVault;
  let github: StubGithubAppMinting;
  let tokens: CachedAgentInstallationTokens;
  beforeEach(async () => {
    apps = new InMemoryAgentGithubApps();
    vault = SealedAgentApps.vault(apps);
    github = new StubGithubAppMinting();
    tokens = new CachedAgentInstallationTokens({
      vault,
      apps,
      minting: github,
    });
    await vault.hold(heldAgentApp);
  });

  it('marks the identity broken when the installation is suspended', async () => {
    github.failure = StubGithubAppMinting.suspended();

    await expect(tokens.mint(profile)).rejects.toBeInstanceOf(
      AgentGithubAppRefusedError,
    );

    const app = await vault.describe(profile);
    expect(app?.broken?.reason).toContain('suspended');
  });

  it('leaves the identity whole on a rate-limit 403', async () => {
    const limited = StubGithubAppMinting.rateLimited();
    github.failure = limited;

    await expect(tokens.mint(profile)).rejects.toBe(limited);
    expect((await vault.describe(profile))?.broken).toBeNull();
  });
});
