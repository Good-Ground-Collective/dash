import { z } from 'zod';

import { ClaudeTokenFixtures } from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-fixtures.ts';
import { StubGithubAppMinting } from '#src/agent-profiles/__tests__/support/stub-github-app-minting.ts';
import type { RevokedCredentialRuns } from '#src/agent-profiles/contracts/revoked-credential-runs.ts';
import { DrizzleAgentGithubAppRepository } from '#src/agent-profiles/repositories/agent-github-apps/agent-github-app-repository.ts';
import { DrizzleAgentProfileBenchRepository } from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-bench-repository.ts';
import { DrizzleAgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import { DrizzleClaudeTokenLoanRepository } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loan-repository.ts';
import { DrizzleClaudeTokenRepository } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import { SealedAgentAppKeyVault } from '#src/agent-profiles/services/agent-app-key-vault/agent-app-key-vault.ts';
import { VerifiedAgentGithubApps } from '#src/agent-profiles/services/agent-github-apps/agent-github-apps.ts';
import { StoredAgentTokenLoans } from '#src/agent-profiles/services/agent-token-loans/agent-token-loans.ts';
import { SealedClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';
import { StoredOwnedClaudeTokens } from '#src/agent-profiles/services/owned-claude-tokens/owned-claude-tokens.ts';
import { StoredWorkspaceAgentProfiles } from '#src/agent-profiles/services/workspace-agent-profiles/workspace-agent-profiles.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { FakeConnectFlow } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import type { UnlinkedAccountRuns } from '#src/connections/contracts/account-unlink/unlinked-account-runs.ts';
import { DrizzleConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import { DrizzleLinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import { RunStoppingAccountUnlink } from '#src/connections/services/account-unlink/account-unlink.ts';
import { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import type { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const revocationTriggersPropsSchema = z.object({
  store: z.custom<TasksDatabase>(),
  runs: z.custom<() => RevokedCredentialRuns & UnlinkedAccountRuns>(),
});

/** The four things a person does that take a credential away, over Postgres, stopping runs through `runs`. */
export class RevocationTriggers {
  readonly tokens: StoredOwnedClaudeTokens;
  readonly loans: StoredAgentTokenLoans;
  readonly github: OwnedConnections;
  readonly flow = new FakeConnectFlow();
  readonly unlinking: RunStoppingAccountUnlink;
  readonly agents: StoredWorkspaceAgentProfiles;
  readonly apps: DrizzleAgentGithubAppRepository;
  readonly appKeys: SealedAgentAppKeyVault;

  constructor(props: z.input<typeof revocationTriggersPropsSchema>) {
    const { store, runs } = revocationTriggersPropsSchema.parse(props);
    const { database } = store;
    const loans = new DrizzleClaudeTokenLoanRepository({ database });
    const vault = new SealedClaudeTokenVault({
      tokens: new DrizzleClaudeTokenRepository({ database }),
      cipher: ClaudeTokenFixtures.cipher(),
    });
    const updates = { announce: () => {} };
    this.tokens = new StoredOwnedClaudeTokens({
      vault,
      loans,
      updates,
      revokedRuns: runs,
    });
    this.loans = new StoredAgentTokenLoans({
      vault,
      loans,
      updates,
      revokedRuns: runs,
    });
    this.github = new OwnedConnections({
      provider: 'github',
      flow: this.flow,
      connections: new DrizzleConnectionRepository({ database }),
      linkedAccounts: new DrizzleLinkedAccountRepository({ database }),
      cipher: new AesGcmTokenCipher({
        secret: 'github-token-secret-used-only-by-tests',
      }),
    });
    this.unlinking = new RunStoppingAccountUnlink({
      connections: this.github,
      runs,
    });
    this.apps = new DrizzleAgentGithubAppRepository({ database });
    this.appKeys = new SealedAgentAppKeyVault({
      keys: this.apps,
      cipher: new AesGcmTokenCipher({
        secret: 'test-app-key-secret-of-32-characters',
      }),
    });
    this.agents = new StoredWorkspaceAgentProfiles({
      profiles: new DrizzleAgentProfileRepository({ database }),
      assignments: new DrizzleAgentProfileBenchRepository({ database }),
      principals: new DrizzleServicePrincipalRepository({ database }),
      updates: { announce: () => {} },
      githubApps: new VerifiedAgentGithubApps({
        vault: this.appKeys,
        minting: new StubGithubAppMinting(),
      }),
      revokedRuns: runs,
    });
  }

  async linkGithub(userId: string): Promise<void> {
    await this.github.link({
      userId,
      code: 'good',
      redirectUrl: 'http://localhost:3000/integrations/github/callback',
    });
  }

  /** Links GitHub with a grant that lasts long enough to be served to a run. */
  async linkLastingGithub(userId: string): Promise<void> {
    const lasting = new Date(Date.now() + 60 * 60_000).toISOString();
    this.flow.grant = {
      accessToken: 'access-lasting',
      accessTokenExpiresAt: lasting,
      refreshToken: 'refresh-lasting',
      refreshTokenExpiresAt: lasting,
    };
    await this.linkGithub(userId);
  }

  async connectApp(agentProfileId: string): Promise<void> {
    await this.appKeys.hold({
      workspaceId: foundingWorkspaceId,
      agentProfileId,
      appId: '1234',
      slug: 'acme-agent',
      installationId: '42',
      botLogin: 'acme-agent[bot]',
      privateKey: 'a-private-key-used-only-by-tests',
    });
  }
}
