import { beforeEach, describe, expect, it } from 'vitest';

import { InMemoryAgentGithubApps } from '#src/agent-profiles/__tests__/support/in-memory-agent-github-apps.ts';
import {
  heldAgentApp,
  SealedAgentApps,
} from '#src/agent-profiles/__tests__/support/sealed-agent-apps.ts';
import { StubGithubAppMinting } from '#src/agent-profiles/__tests__/support/stub-github-app-minting.ts';
import type { SealedAgentAppKeyVault } from '#src/agent-profiles/services/agent-app-key-vault/agent-app-key-vault.ts';
import { VaultedAgentGithubGrants } from '#src/agent-profiles/services/agent-github-grants/agent-github-grants.ts';

const profile = {
  workspaceId: heldAgentApp.workspaceId,
  agentProfileId: heldAgentApp.agentProfileId,
};

describe('VaultedAgentGithubGrants', () => {
  let vault: SealedAgentAppKeyVault;
  let github: StubGithubAppMinting;
  let grants: VaultedAgentGithubGrants;
  beforeEach(() => {
    vault = SealedAgentApps.vault(new InMemoryAgentGithubApps());
    github = new StubGithubAppMinting();
    grants = new VaultedAgentGithubGrants({ vault, minting: github });
  });

  it('answers what the installation grants', async () => {
    await vault.hold(heldAgentApp);

    await expect(grants.of(profile)).resolves.toEqual({
      state: 'connected',
      permissions: {
        contents: 'write',
        pullRequests: 'write',
        issues: 'write',
        organizationProjects: 'write',
      },
      repositories: ['example/widgets'],
    });
  });

  it('answers not connected without an App, or with identities off', async () => {
    const off = new VaultedAgentGithubGrants({ vault: null, minting: github });

    await expect(grants.of(profile)).resolves.toEqual({
      state: 'not_connected',
    });
    await expect(off.of(profile)).resolves.toEqual({ state: 'not_connected' });
  });

  it('is broken when the installation is gone', async () => {
    await vault.hold(heldAgentApp);
    github.grant = null;

    await expect(grants.of(profile)).resolves.toEqual({
      state: 'broken',
      reason: 'The installation is gone.',
    });
  });

  it('is broken when the installation is suspended', async () => {
    await vault.hold(heldAgentApp);
    github.grant = {
      suspended: true,
      permissions: {
        contents: 'write',
        pullRequests: 'write',
        issues: 'write',
        organizationProjects: 'write',
      },
      repositories: [],
    };

    await expect(grants.of(profile)).resolves.toEqual({
      state: 'broken',
      reason: 'The installation is suspended.',
    });
  });
});
