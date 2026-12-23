import { describe, expect, it } from 'vitest';

import { StubGithubAppMinting } from '#src/agent-profiles/__tests__/support/stub-github-app-minting.ts';
import { AgentIdentityUnavailableError } from '#src/agent-profiles/errors.ts';
import { VerifiedAgentGithubApps } from '#src/agent-profiles/services/agent-github-apps/agent-github-apps.ts';

describe('VerifiedAgentGithubApps while identities are turned off', () => {
  const github = new StubGithubAppMinting();
  const apps = new VerifiedAgentGithubApps({ vault: null, minting: github });

  it('refuses every change without asking GitHub', async () => {
    await expect(
      apps.connect({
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
      apps.disconnect({ agentProfileId: 'profile-1' }),
    ).rejects.toBeInstanceOf(AgentIdentityUnavailableError);
    expect(github.verified).toEqual([]);
  });

  it('lists no Apps', async () => {
    await expect(
      apps.listFor({ agentProfileIds: ['profile-1'] }),
    ).resolves.toEqual(new Map());
  });
});
