import { describe, expect, it } from 'vitest';

import { InMemoryAgentGithubApps } from '#src/agent-profiles/__tests__/support/in-memory-agent-github-apps.ts';
import {
  heldAgentApp,
  SealedAgentApps,
} from '#src/agent-profiles/__tests__/support/sealed-agent-apps.ts';
import { StubGithubAppMinting } from '#src/agent-profiles/__tests__/support/stub-github-app-minting.ts';
import {
  AgentIdentityUnavailableError,
  GithubAppRejectedError,
  GithubUnreachableError,
} from '#src/agent-profiles/errors.ts';
import { VerifiedAgentGithubApps } from '#src/agent-profiles/services/agent-github-apps/agent-github-apps.ts';

describe('VerifiedAgentGithubApps while identities are turned off', () => {
  const github = new StubGithubAppMinting();
  const apps = new VerifiedAgentGithubApps({ vault: null, minting: github });

  it('refuses every change without asking GitHub', async () => {
    await expect(
      apps.connect({
        workspaceId: 'workspace-1',
        agentProfileId: 'profile-1',
        app: {
          appId: '1',
          slug: 'a',
          installationId: '2',
          privateKey: 'key',
        },
      }),
    ).rejects.toBeInstanceOf(AgentIdentityUnavailableError);
    await expect(
      apps.disconnect({
        workspaceId: 'workspace-1',
        agentProfileId: 'profile-1',
      }),
    ).rejects.toBeInstanceOf(AgentIdentityUnavailableError);
    expect(github.verified).toEqual([]);
  });

  it('lists no Apps', async () => {
    await expect(
      apps.listFor({
        workspaceId: 'workspace-1',
        agentProfileIds: ['profile-1'],
      }),
    ).resolves.toEqual(new Map());
  });
});

describe('VerifiedAgentGithubApps when GitHub answers against the App', () => {
  const { workspaceId, agentProfileId, botLogin: _, ...app } = heldAgentApp;
  const key = { workspaceId, agentProfileId };

  it('rejects a suspended installation and stores nothing', async () => {
    const github = new StubGithubAppMinting();
    github.check = { ok: false, reason: 'suspended', missing: [] };
    const vault = SealedAgentApps.vault(new InMemoryAgentGithubApps());
    const apps = new VerifiedAgentGithubApps({ vault, minting: github });

    await expect(apps.connect({ ...key, app })).rejects.toBeInstanceOf(
      GithubAppRejectedError,
    );
    expect(await vault.describe(key)).toBeNull();
  });

  it('asks the person to try again on a rate-limit 403', async () => {
    const github = new StubGithubAppMinting();
    github.failure = StubGithubAppMinting.rateLimited();
    const vault = SealedAgentApps.vault(new InMemoryAgentGithubApps());
    const apps = new VerifiedAgentGithubApps({ vault, minting: github });

    await expect(apps.connect({ ...key, app })).rejects.toBeInstanceOf(
      GithubUnreachableError,
    );
    expect(await vault.describe(key)).toBeNull();
  });
});
