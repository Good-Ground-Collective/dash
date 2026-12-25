import {
  GuestOrganizationNotFoundError,
  GuestTokenForbiddenByOrganizationError,
  type GuestTokenInspector,
  GuestTokenRejectedError,
  GuestTokenScopesMissingError,
  GuestTokenSsoRequiredError,
  GuestTokenUnavailableError,
  type InspectedGuestToken,
  TrackerRateLimitedError,
} from '@dash/integrations-core';

import type {
  GithubGuest,
  GithubGuestAdded,
  GithubGuestList,
} from '#src/connections/contracts/github-guests.ts';
import {
  GithubGuestNotFoundError,
  GithubGuestRefusedError,
  GithubGuestUnavailableError,
} from '#src/connections/errors.ts';
import type { GithubGuestThrottle } from '#src/connections/services/github-guest-throttle/github-guest-throttle.ts';
import type {
  GithubGuestVault,
  HeldGithubGuest,
} from '#src/connections/services/github-guest-vault/github-guest-vault.ts';

/**
 * The GitHub organizations a workspace reads as a guest, each with a classic token that has
 * the `repo` and `read:org` scopes. A token is checked with GitHub before it is kept, and the
 * web only ever learns the organization, the account the token acts as, the last four
 * characters and when it expires. Adding and removing count against the rate limit of the
 * person doing it.
 */
export interface GithubGuests {
  list(props: { workspaceId: string }): Promise<GithubGuestList>;
  /**
   * Checks the token with GitHub and keeps it as a new guest connection. Throws
   * `GithubGuestRefusedError` when GitHub rejects the token, it is a fine-grained token,
   * the organization forbids it by token policy or IP restriction, it lacks `repo` or `read:org`, the organization wants it authorized for single sign-on,
   * it reaches none of the organization's private repositories, or the organization is
   * already added, and `GithubGuestUnavailableError` when GitHub gives no usable answer.
   * A token with scopes beyond those two is kept, with a `warning` naming them.
   */
  add(props: {
    userId: string;
    workspaceId: string;
    organization: string;
    token: string;
  }): Promise<GithubGuestAdded>;
  /** Deletes the guest connection with its token and anything read through it, and answers the guest connections left. Throws `GithubGuestNotFoundError` unless the workspace has it. */
  remove(props: {
    userId: string;
    workspaceId: string;
    connectionId: string;
  }): Promise<GithubGuestList>;
}

export class VaultedGithubGuests implements GithubGuests {
  private readonly vault: GithubGuestVault;
  private readonly inspector: GuestTokenInspector;
  private readonly throttle: GithubGuestThrottle;

  constructor(props: {
    vault: GithubGuestVault;
    inspector: GuestTokenInspector;
    throttle: GithubGuestThrottle;
  }) {
    this.vault = props.vault;
    this.inspector = props.inspector;
    this.throttle = props.throttle;
  }

  async list(props: { workspaceId: string }): Promise<GithubGuestList> {
    return {
      guests: (await this.vault.list(props)).map(VaultedGithubGuests.shown),
    };
  }

  async add(props: {
    userId: string;
    workspaceId: string;
    organization: string;
    token: string;
  }): Promise<GithubGuestAdded> {
    this.throttle.attempt({ userId: props.userId });
    const inspected = await this.inspect(props);
    VaultedGithubGuests.require({ inspected });

    const held = await this.vault.hold({
      userId: props.userId,
      workspaceId: props.workspaceId,
      organization: inspected.organization,
      viewerLogin: inspected.viewerLogin,
      token: props.token,
      expiresAt:
        inspected.expiresAt === null ? null : new Date(inspected.expiresAt),
    });
    if (held === null) {
      throw new GithubGuestRefusedError({
        reason: 'already-connected',
        message: `${inspected.organization.login} is already connected. Remove it first to add a new token.`,
      });
    }
    return {
      ...VaultedGithubGuests.shown(held),
      warning: VaultedGithubGuests.warning({ inspected }),
    };
  }

  async remove(props: {
    userId: string;
    workspaceId: string;
    connectionId: string;
  }): Promise<GithubGuestList> {
    this.throttle.attempt({ userId: props.userId });
    const discarded = await this.vault.discard(props);
    if (!discarded) {
      throw new GithubGuestNotFoundError({ connectionId: props.connectionId });
    }
    return this.list(props);
  }

  private async inspect(props: {
    organization: string;
    token: string;
  }): Promise<InspectedGuestToken> {
    try {
      return await this.inspector.inspect({
        organization: props.organization,
        token: props.token,
      });
    } catch (error) {
      if (error instanceof GuestTokenRejectedError) {
        throw new GithubGuestRefusedError({
          reason: 'bad-token',
          message:
            'GitHub rejected that token. Check that you copied all of it and that it hasn’t expired or been revoked.',
        });
      }
      if (error instanceof GuestOrganizationNotFoundError) {
        throw new GithubGuestRefusedError({
          reason: 'wrong-organization',
          message: `GitHub shows no organization named ${props.organization}. Use the name in github.com/<name>.`,
        });
      }
      if (error instanceof GuestTokenScopesMissingError) {
        throw new GithubGuestRefusedError({
          reason: 'missing-scope',
          message: `That token lacks the ${error.missing.join(' and ')} scope${error.missing.length === 1 ? '' : 's'}. Dash needs repo, to read private repositories and their checks, and read:org, to read team review requests. Make a new token with both.`,
        });
      }
      if (error instanceof GuestTokenSsoRequiredError) {
        const where =
          error.authorizeUrl === null ? '' : ` at ${error.authorizeUrl}`;
        throw new GithubGuestRefusedError({
          reason: 'sso-required',
          message: `Authorize this token for ${error.organization} single sign-on on GitHub${where}, then add it again.`,
        });
      }
      if (error instanceof GuestTokenForbiddenByOrganizationError) {
        throw new GithubGuestRefusedError({
          reason: 'organization-forbids',
          message: `${error.organization} refused this token: ${error.reason} Its token policy or IP allow list may bar it; ask an organization owner, then add it again.`,
        });
      }
      if (error instanceof GuestTokenUnavailableError) {
        throw new GithubGuestUnavailableError({ cause: error });
      }
      if (error instanceof TrackerRateLimitedError) {
        throw new GithubGuestUnavailableError({
          cause: error,
          retryAt: error.resetAt,
        });
      }
      throw error;
    }
  }

  /** Refuses a fine-grained token, and a classic one that reaches none of the organization's private repositories. */
  private static require(props: { inspected: InspectedGuestToken }): void {
    const { inspected } = props;
    const { login } = inspected.organization;
    if (inspected.fineGrained) {
      throw new GithubGuestRefusedError({
        reason: 'fine-grained',
        message:
          'Dash needs a classic personal access token. GitHub gives fine-grained tokens no way to read check results, so pull requests would never show their CI state.',
      });
    }
    if (!inspected.readsPrivateRepositories) {
      throw new GithubGuestRefusedError({
        reason: 'wrong-organization',
        message: `That token doesn’t reach private repositories of ${login}. Use a token from an account that is a member of ${login} and can see its repositories.`,
      });
    }
  }

  private static warning(props: {
    inspected: InspectedGuestToken;
  }): string | null {
    const { extraScopes } = props.inspected;
    return extraScopes.length === 0
      ? null
      : `This token also carries ${extraScopes.join(', ')}, which Dash doesn’t need. Make a token with only repo and read:org to give it less.`;
  }

  private static shown(held: HeldGithubGuest): GithubGuest {
    return {
      id: held.connectionId,
      organization: held.organization,
      viewerLogin: held.viewerLogin,
      token: {
        set: true,
        lastFour: held.lastFour,
        fineGrained: held.fineGrained,
      },
      reviewAccess: held.reviewAccess,
      expiresAt: held.expiresAt,
      checkedAt: held.checkedAt,
      connectedAt: held.connectedAt,
    };
  }
}
