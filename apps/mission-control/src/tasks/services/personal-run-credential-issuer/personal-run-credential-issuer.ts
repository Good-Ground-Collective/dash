import { z } from 'zod';

import { githubFailureSchema } from '#src/agent-profiles/definitions/github-failure/github-failure.ts';
import { GithubUnreachableError } from '#src/agent-profiles/errors.ts';
import type {
  RunClaudeToken,
  RunClaudeTokens,
} from '#src/agent-profiles/services/run-claude-tokens/run-claude-tokens.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';

/** A served GitHub token has at least this long left, so the bench can refresh it ahead of expiry. */
const minimumGithubLifetimeMs = 15 * 60_000;

/** The expiry answered for a token GitHub set none on, so the bench still asks again. */
const unexpiringTokenLifetimeMs = 60 * 60_000;

const linkedPersonalRunCredentialIssuerPropsSchema = z.object({
  claudeTokens: z.custom<RunClaudeTokens>(),
  ownedGithub:
    z.custom<
      () => Pick<OwnedConnections, 'userGrant' | 'linkedAccount'> | undefined
    >(),
});

/** What a run with no agent works with: its starter's own Claude token and GitHub account. */
export interface PersonalRunCredential {
  claude: RunClaudeToken;
  /** Null when the run goes on without GitHub. */
  github: { token: string; expiresAt: string; login: string } | null;
}

export interface PersonalRunCredentialIssuer {
  /**
   * The credentials of a run `starterUserId` started, claimed at `claimedAt`, that draws on
   * `claudeTokenId`. Refuses the Claude token as `RunClaudeTokens.open` does. GitHub is null when
   * it isn't configured, the starter has linked no account or must authorize again. Throws
   * `GithubUnreachableError` when GitHub fails to refresh their token.
   */
  issue(props: {
    workspaceId: string;
    starterUserId: string;
    claudeTokenId: string | null;
    claimedAt: Date;
  }): Promise<PersonalRunCredential>;
}

/**
 * Reaches GitHub as the starter's linked account, refreshing their token early. Refreshes of one
 * person's grant are serialized only within a process: with several Mission Control processes two
 * can spend the same refresh token, and the loser reads as needing to authorize again, so that run
 * goes on without GitHub. A refresh also ends the token the starter's other runs hold, because
 * GitHub revokes the old access token when its refresh token is used. Those runs get the new one
 * when they next ask.
 */
export class LinkedPersonalRunCredentialIssuer implements PersonalRunCredentialIssuer {
  private readonly claudeTokens: RunClaudeTokens;
  private readonly ownedGithub: () =>
    Pick<OwnedConnections, 'userGrant' | 'linkedAccount'> | undefined;

  constructor(
    props: z.input<typeof linkedPersonalRunCredentialIssuerPropsSchema>,
  ) {
    const parsed = linkedPersonalRunCredentialIssuerPropsSchema.parse(props);
    this.claudeTokens = parsed.claudeTokens;
    this.ownedGithub = parsed.ownedGithub;
  }

  async issue(props: {
    workspaceId: string;
    starterUserId: string;
    claudeTokenId: string | null;
    claimedAt: Date;
  }): Promise<PersonalRunCredential> {
    const claude = await this.claudeTokens.open(props);
    const github = await this.githubToken({ userId: props.starterUserId });

    return { claude, github };
  }

  private async githubToken(props: {
    userId: string;
  }): Promise<PersonalRunCredential['github']> {
    const owned = this.ownedGithub();
    if (owned === undefined) {
      return null;
    }

    try {
      const grant = await owned.userGrant({
        userId: props.userId,
        minimumLifetimeMs: minimumGithubLifetimeMs,
      });
      const account = grant === null ? null : await owned.linkedAccount(props);
      if (grant === null || account === null) {
        return null;
      }
      return {
        token: grant.accessToken,
        expiresAt:
          grant.accessTokenExpiresAt ??
          new Date(Date.now() + unexpiringTokenLifetimeMs).toISOString(),
        login: account.login,
      };
    } catch (error) {
      if (githubFailureSchema.safeParse(error).success) {
        throw new GithubUnreachableError({ cause: error });
      }
      throw error;
    }
  }
}
