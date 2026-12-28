import { z } from 'zod';

import { agentProfilePeople } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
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
  type AgentRunCredentialIssuer,
  StoredAgentRunCredentialIssuer,
} from '#src/agent-profiles/services/agent-run-credential-issuer/agent-run-credential-issuer.ts';
import {
  CheckedRunClaudeTokens,
  type RunClaudeTokens,
} from '#src/agent-profiles/services/run-claude-tokens/run-claude-tokens.ts';
import { SealedClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';
import { FoundingMembers } from '#src/workspaces/__tests__/support/founding-members.ts';
import type { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const agentRunCredentialIssuerWorldPropsSchema = z.object({
  workspaces: z
    .custom<InMemoryWorkspaces>()
    .default(() => FoundingMembers.of(Object.values(agentProfilePeople))),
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
export class AgentRunCredentialIssuerWorld {
  readonly claudeTokens: LentClaudeTokenWorld;
  readonly workspaces: InMemoryWorkspaces;
  readonly profiles = new InMemoryAgentProfiles();
  readonly apps = new InMemoryAgentGithubApps();
  readonly appKeys: SealedAgentAppKeyVault = SealedAgentApps.vault(this.apps);
  readonly github = new StubGithubAppMinting();
  readonly privateKey = StubGithubAppMinting.privateKey();
  readonly issuer: AgentRunCredentialIssuer;

  constructor(
    props: z.input<typeof agentRunCredentialIssuerWorldPropsSchema> = {},
  ) {
    const parsed = agentRunCredentialIssuerWorldPropsSchema.parse(props);
    this.claudeTokens = parsed.claudeTokens;
    this.workspaces = parsed.workspaces;
    this.issuer = this.issuerWith();
  }

  /**
   * The same records as read by a server with `cipher` for Claude tokens and `appKeys` for App
   * keys, each null when its secret is unset.
   */
  issuerWith(
    props: {
      cipher?: ReturnType<typeof ClaudeTokenFixtures.cipher> | null;
      appKeys?: SealedAgentAppKeyVault | null;
    } = {},
  ): AgentRunCredentialIssuer {
    const { cipher = ClaudeTokenFixtures.cipher(), appKeys = this.appKeys } =
      props;
    return new StoredAgentRunCredentialIssuer({
      profiles: this.profiles,
      githubApps: this.apps,
      installationTokens: new CachedAgentInstallationTokens({
        vault: appKeys,
        apps: this.apps,
        minting: this.github,
      }),
      claudeTokens: this.runClaudeTokens({ cipher }),
      loans: this.claudeTokens.selection,
    });
  }

  /** The checked Claude tokens of the world's records, opened with `cipher`. */
  runClaudeTokens(
    props: {
      cipher?: ReturnType<typeof ClaudeTokenFixtures.cipher> | null;
    } = {},
  ): RunClaudeTokens {
    const { cipher = ClaudeTokenFixtures.cipher() } = props;
    return new CheckedRunClaudeTokens({
      tokens: this.claudeTokens.tokens,
      claudeTokens: new SealedClaudeTokenVault({
        tokens: this.claudeTokens.tokens,
        cipher,
      }),
      tokenRunReports: this.claudeTokens.runReports,
      workspaces: this.workspaces,
    });
  }

  /** A run of a new agent's, claimed now, on a token lent to it. */
  async claimedRun(
    changes: Parameters<AgentRunCredentialIssuerWorld['agent']>[0],
  ) {
    const agentProfileId = await this.agent(changes);
    const claudeTokenId = await this.claudeTokens.lend({
      agentId: agentProfileId,
    });
    return {
      workspaceId: foundingWorkspaceId,
      agentProfileId,
      starterUserId: agentProfilePeople.ada,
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
      workspaceId: foundingWorkspaceId,
      ownerUserId: props.ownerUserId ?? agentProfilePeople.ada,
      name: `Agent ${crypto.randomUUID()}`,
      persona: props.persona ?? 'Answer briefly.',
      personaEnabled: props.personaEnabled ?? true,
      plugins: props.plugins ?? ['flight-rules'],
    });
    if (props.identity ?? true) {
      await this.appKeys.hold({
        workspaceId: foundingWorkspaceId,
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
