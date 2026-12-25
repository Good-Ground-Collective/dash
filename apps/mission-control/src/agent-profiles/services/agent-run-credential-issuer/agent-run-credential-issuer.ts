import { z } from 'zod';

import {
  AgentGithubAppNotConnectedError,
  AgentGithubAppRefusedError,
  AgentIdentityBrokenError,
  AgentProfileNotFoundError,
  GithubUnreachableError,
  RunClaudeTokenUnavailableError,
} from '#src/agent-profiles/errors.ts';
import type { AgentGithubAppRepository } from '#src/agent-profiles/repositories/agent-github-apps/agent-github-app-repository.ts';
import type { AgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import type { ClaudeTokenRepository } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import type {
  AgentInstallationToken,
  AgentInstallationTokens,
} from '#src/agent-profiles/services/agent-installation-tokens/agent-installation-tokens.ts';
import type { ClaudeTokenRunReports } from '#src/agent-profiles/services/claude-token-run-reports/claude-token-run-reports.ts';
import type { ClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const storedAgentRunCredentialIssuerPropsSchema = z.object({
  profiles: z.custom<Pick<AgentProfileRepository, 'get'>>(),
  githubApps: z.custom<Pick<AgentGithubAppRepository, 'find'>>(),
  installationTokens: z.custom<AgentInstallationTokens>(),
  tokens: z.custom<Pick<ClaudeTokenRepository, 'find'>>(),
  claudeTokens: z.custom<Pick<ClaudeTokenVault, 'open'>>(),
  tokenRunReports: z.custom<Pick<ClaudeTokenRunReports, 'markBroken'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** An HTTP error from GitHub, whose status is GitHub's and not the answer to give the bench. */
const githubFailureSchema = z.object({ status: z.number() });

const unopenableTokenReason =
  'Mission Control can no longer open this token. Add it again.';

/** What a run of an agent works with. The App private key is never part of it. */
export interface AgentRunCredential {
  /** Null for an agent with no GitHub identity. */
  github: AgentInstallationToken | null;
  claude: { tokenId: string; token: string };
  name: string;
  /** Null while the agent's persona is turned off. */
  persona: string | null;
  plugins: string[];
}

export interface AgentRunCredentialIssuer {
  /**
   * The credentials of a run `starterUserId` started, claimed at `claimedAt`, that draws on
   * `claudeTokenId`. Throws
   * `AgentProfileNotFoundError` when the agent profile is gone or isn't `workspaceId`'s. Throws
   * `RunClaudeTokenUnavailableError` when that token is gone, broken, not the starter's or no longer
   * opens, marking it broken in the last case, and when the starter has left the workspace. Throws `AgentIdentityBrokenError` when the agent's GitHub identity is
   * broken or GitHub refuses it, and `GithubUnreachableError` when GitHub fails any other way.
   * Lets `AgentIdentityUnavailableError` through for an agent with an unbroken App while agent
   * identities are turned off.
   */
  issue(props: {
    workspaceId: string;
    agentProfileId: string;
    starterUserId: string;
    claudeTokenId: string | null;
    claimedAt: Date;
  }): Promise<AgentRunCredential>;
}

/** Gathers a run's credentials from the agent's stored profile, GitHub App and Claude token. */
export class StoredAgentRunCredentialIssuer implements AgentRunCredentialIssuer {
  private readonly profiles: Pick<AgentProfileRepository, 'get'>;
  private readonly githubApps: Pick<AgentGithubAppRepository, 'find'>;
  private readonly installationTokens: AgentInstallationTokens;
  private readonly tokens: Pick<ClaudeTokenRepository, 'find'>;
  private readonly claudeTokens: Pick<ClaudeTokenVault, 'open'>;
  private readonly tokenRunReports: Pick<ClaudeTokenRunReports, 'markBroken'>;
  private readonly workspaces: Pick<WorkspaceRepository, 'membership'>;

  constructor(
    props: z.input<typeof storedAgentRunCredentialIssuerPropsSchema>,
  ) {
    const parsed = storedAgentRunCredentialIssuerPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.githubApps = parsed.githubApps;
    this.installationTokens = parsed.installationTokens;
    this.tokens = parsed.tokens;
    this.claudeTokens = parsed.claudeTokens;
    this.tokenRunReports = parsed.tokenRunReports;
    this.workspaces = parsed.workspaces;
  }

  async issue(props: {
    workspaceId: string;
    agentProfileId: string;
    starterUserId: string;
    claudeTokenId: string | null;
    claimedAt: Date;
  }): Promise<AgentRunCredential> {
    const profile = await this.profiles.get({
      workspaceId: props.workspaceId,
      id: props.agentProfileId,
    });
    if (profile === null) {
      throw new AgentProfileNotFoundError(props);
    }

    const claude = await this.claudeToken(props);
    const github = await this.githubToken(props);

    return {
      github,
      claude,
      name: profile.name,
      persona: profile.personaEnabled ? profile.persona : null,
      plugins: profile.plugins,
    };
  }

  private async claudeToken(props: {
    workspaceId: string;
    starterUserId: string;
    claudeTokenId: string | null;
    claimedAt: Date;
  }): Promise<AgentRunCredential['claude']> {
    const { claudeTokenId, claimedAt } = props;
    if (claudeTokenId === null) {
      throw new RunClaudeTokenUnavailableError();
    }
    const stored = await this.tokens.find({ id: claudeTokenId });
    if (
      stored === null ||
      stored.brokenAt !== null ||
      stored.ownerUserId !== props.starterUserId
    ) {
      throw new RunClaudeTokenUnavailableError();
    }
    const membership = await this.workspaces.membership({
      userId: props.starterUserId,
      workspaceId: props.workspaceId,
    });
    if (membership === null) {
      throw new RunClaudeTokenUnavailableError();
    }

    const token = await this.claudeTokens.open({ id: claudeTokenId });
    if (token === null) {
      await this.tokenRunReports.markBroken({
        claudeTokenId,
        reason: unopenableTokenReason,
        at: new Date(),
        claimedAt,
      });
      throw new RunClaudeTokenUnavailableError();
    }
    return { tokenId: claudeTokenId, token };
  }

  private async githubToken(props: {
    agentProfileId: string;
  }): Promise<AgentInstallationToken | null> {
    const { agentProfileId } = props;
    const app = await this.githubApps.find({ agentProfileId });
    if (app === null) {
      return null;
    }
    if (app.brokenAt !== null) {
      throw new AgentIdentityBrokenError({ agentProfileId });
    }

    try {
      return await this.installationTokens.mint({ agentProfileId });
    } catch (error) {
      if (
        error instanceof AgentGithubAppRefusedError ||
        error instanceof AgentGithubAppNotConnectedError
      ) {
        throw new AgentIdentityBrokenError({ agentProfileId, cause: error });
      }
      if (githubFailureSchema.safeParse(error).success) {
        throw new GithubUnreachableError({ cause: error });
      }
      throw error;
    }
  }
}
