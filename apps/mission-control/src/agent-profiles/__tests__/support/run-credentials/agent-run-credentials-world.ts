import { z } from 'zod';

import { agentProfileOwners } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { ClaudeTokenFixtures } from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-fixtures.ts';
import { InMemoryLentClaudeTokenStore } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-lent-claude-token-store.ts';
import { LentClaudeTokenWorld } from '#src/agent-profiles/__tests__/support/claude-tokens/lent-claude-token-world.ts';
import { InMemoryAgentGithubApps } from '#src/agent-profiles/__tests__/support/in-memory-agent-github-apps.ts';
import { InMemoryAgentProfiles } from '#src/agent-profiles/__tests__/support/in-memory-agent-profiles.ts';
import { SealedAgentApps } from '#src/agent-profiles/__tests__/support/sealed-agent-apps.ts';
import { StubGithubAppMinting } from '#src/agent-profiles/__tests__/support/stub-github-app-minting.ts';
import type { SealedAgentAppKeyVault } from '#src/agent-profiles/services/agent-app-key-vault/agent-app-key-vault.ts';
import { CachedAgentInstallationTokens } from '#src/agent-profiles/services/agent-installation-tokens/agent-installation-tokens.ts';
import {
  type AgentRunCredentials,
  StoredAgentRunCredentials,
} from '#src/agent-profiles/services/agent-run-credentials/agent-run-credentials.ts';
import { SealedClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';

const agentRunCredentialsWorldPropsSchema = z.object({
  claudeTokens: z
    .custom<LentClaudeTokenWorld>()
    .default(
      () =>
        new LentClaudeTokenWorld({ store: new InMemoryLentClaudeTokenStore() }),
    ),
});

/**
 * Run credentials over in-memory agents, their sealed App keys and lent Claude tokens, and a
 * stubbed GitHub.
 */
export class AgentRunCredentialsWorld {
  readonly claudeTokens: LentClaudeTokenWorld;
  readonly profiles = new InMemoryAgentProfiles();
  readonly apps = new InMemoryAgentGithubApps();
  readonly appKeys: SealedAgentAppKeyVault = SealedAgentApps.vault(this.apps);
  readonly github = new StubGithubAppMinting();
  readonly privateKey = StubGithubAppMinting.privateKey();
  readonly credentials: AgentRunCredentials;

  constructor(props: z.input<typeof agentRunCredentialsWorldPropsSchema> = {}) {
    this.claudeTokens =
      agentRunCredentialsWorldPropsSchema.parse(props).claudeTokens;
    this.credentials = this.credentialsWith(ClaudeTokenFixtures.cipher());
  }

  /** The same records as read by a server with `cipher` for Claude tokens. */
  credentialsWith(
    cipher: ReturnType<typeof ClaudeTokenFixtures.cipher> | null,
  ): AgentRunCredentials {
    return new StoredAgentRunCredentials({
      profiles: this.profiles,
      githubApps: this.apps,
      installationTokens: new CachedAgentInstallationTokens({
        vault: this.appKeys,
        apps: this.apps,
        minting: this.github,
      }),
      tokens: this.claudeTokens.tokens,
      claudeTokens: new SealedClaudeTokenVault({
        tokens: this.claudeTokens.tokens,
        cipher,
      }),
      tokenRunReports: this.claudeTokens.runReports,
    });
  }

  /** A run of a new agent's, claimed now, on a token lent to it. */
  async claimedRun(changes: Parameters<AgentRunCredentialsWorld['agent']>[0]) {
    const agentProfileId = await this.agent(changes);
    const claudeTokenId = await this.claudeTokens.lend({
      agentId: agentProfileId,
    });
    return {
      ownerUserId: agentProfileOwners.ada,
      agentProfileId,
      claudeTokenId,
      claimedAt: new Date(),
    };
  }

  /**
   * The owner's agent, Ada's unless said otherwise, with a GitHub App unless `identity` is false.
   */
  async agent(
    props: {
      ownerUserId?: string;
      persona?: string;
      personaEnabled?: boolean;
      plugins?: string[];
      identity?: boolean;
    } = {},
  ): Promise<string> {
    const { id } = await this.profiles.create({
      ownerUserId: props.ownerUserId ?? agentProfileOwners.ada,
      name: `Agent ${crypto.randomUUID()}`,
      persona: props.persona ?? 'Answer briefly.',
      personaEnabled: props.personaEnabled ?? true,
      plugins: props.plugins ?? ['flight-rules'],
    });
    if (props.identity ?? true) {
      await this.appKeys.hold({
        agentProfileId: id,
        appId: '1234',
        slug: 'acme-agent',
        installationId: '42',
        botLogin: 'acme-agent[bot]',
        privateKey: this.privateKey,
      });
    }
    return id;
  }
}
