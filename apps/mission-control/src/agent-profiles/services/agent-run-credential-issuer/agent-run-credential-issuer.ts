import { z } from 'zod';

import { githubFailureSchema } from '#src/agent-profiles/definitions/github-failure/github-failure.ts';
import {
  AgentGithubAppNotConnectedError,
  AgentGithubAppRefusedError,
  AgentIdentityBrokenError,
  AgentProfileNotFoundError,
  CredentialsRevokedError,
  GithubUnreachableError,
} from '#src/agent-profiles/errors.ts';
import type { AgentGithubAppRepository } from '#src/agent-profiles/repositories/agent-github-apps/agent-github-app-repository.ts';
import type { AgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import type {
  AgentInstallationToken,
  AgentInstallationTokens,
} from '#src/agent-profiles/services/agent-installation-tokens/agent-installation-tokens.ts';
import type {
  RunClaudeToken,
  RunClaudeTokens,
} from '#src/agent-profiles/services/run-claude-tokens/run-claude-tokens.ts';
import type { ClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';

const storedAgentRunCredentialIssuerPropsSchema = z.object({
  profiles: z.custom<Pick<AgentProfileRepository, 'get'>>(),
  githubApps: z.custom<Pick<AgentGithubAppRepository, 'find'>>(),
  installationTokens: z.custom<AgentInstallationTokens>(),
  claudeTokens: z.custom<RunClaudeTokens>(),
  loans: z.custom<Pick<ClaudeTokenSelection, 'isLent'>>(),
});

/** What a run of an agent works with. The App private key is never part of it. */
export interface AgentRunCredential {
  /** Null for an agent with no GitHub identity. */
  github: AgentInstallationToken | null;
  claude: RunClaudeToken;
  name: string;
  /** Null while the agent's persona is turned off. */
  persona: string | null;
  plugins: string[];
}

export interface AgentRunCredentialIssuer {
  /**
   * The credentials of a run `starterUserId` started, claimed at `claimedAt`, that draws on
   * `claudeTokenId`. Throws `AgentProfileNotFoundError` when the agent profile is gone or isn't
   * `workspaceId`'s. Refuses the Claude token as `RunClaudeTokens.open` does, and with
   * `CredentialsRevokedError` when the starter no longer lends it to the agent. Throws
   * `AgentIdentityBrokenError` when the agent's GitHub identity is broken or GitHub refuses it,
   * and `GithubUnreachableError` when GitHub fails any other way. Lets
   * `AgentIdentityUnavailableError` through for an agent with an unbroken App while agent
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
  private readonly claudeTokens: RunClaudeTokens;
  private readonly loans: Pick<ClaudeTokenSelection, 'isLent'>;

  constructor(
    props: z.input<typeof storedAgentRunCredentialIssuerPropsSchema>,
  ) {
    const parsed = storedAgentRunCredentialIssuerPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.githubApps = parsed.githubApps;
    this.installationTokens = parsed.installationTokens;
    this.claudeTokens = parsed.claudeTokens;
    this.loans = parsed.loans;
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

    const claude = await this.claudeTokens.open(props);
    const lent = await this.loans.isLent({
      workspaceId: props.workspaceId,
      agentProfileId: props.agentProfileId,
      starterUserId: props.starterUserId,
      claudeTokenId: claude.tokenId,
    });
    if (!lent) {
      throw new CredentialsRevokedError();
    }
    const github = await this.githubToken(props);

    return {
      github,
      claude,
      name: profile.name,
      persona: profile.personaEnabled ? profile.persona : null,
      plugins: profile.plugins,
    };
  }

  private async githubToken(props: {
    workspaceId: string;
    agentProfileId: string;
  }): Promise<AgentInstallationToken | null> {
    const { workspaceId, agentProfileId } = props;
    const app = await this.githubApps.find({ workspaceId, agentProfileId });
    if (app === null) {
      return null;
    }
    if (app.brokenAt !== null) {
      throw new AgentIdentityBrokenError({ agentProfileId });
    }

    try {
      return await this.installationTokens.mint({
        workspaceId,
        agentProfileId,
      });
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
