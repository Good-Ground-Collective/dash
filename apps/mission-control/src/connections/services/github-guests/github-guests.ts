import {
  GuestOrganizationNotFoundError,
  type GuestTokenInspector,
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
  type InspectedGuestToken,
  TrackerRateLimitedError,
} from '@dash/integrations-core';

import type {
  GithubGuest,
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
 * The GitHub organizations a person reads as a guest, each with a fine-grained token of
 * their own. A token is checked with GitHub before it is kept, and the web only ever learns
 * the organization, the account the token acts as, the last four characters and when it
 * expires. Adding and removing count against the person's rate limit.
 */
export interface GithubGuests {
  list(props: { userId: string }): Promise<GithubGuestList>;
  /**
   * Checks the token with GitHub and keeps it as a new guest connection. Throws
   * `GithubGuestRefusedError` when GitHub rejects the token, it isn't a fine-grained token
   * of the organization, it can write, or the organization is already added, and
   * `GithubGuestUnavailableError` when GitHub gives no usable answer.
   */
  add(props: {
    userId: string;
    organization: string;
    token: string;
  }): Promise<GithubGuest>;
  /** Deletes the guest connection with its token and anything read through it, and answers the guest connections left. Throws `GithubGuestNotFoundError` unless `userId` added it. */
  remove(props: {
    userId: string;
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

  async list(props: { userId: string }): Promise<GithubGuestList> {
    return {
      guests: (await this.vault.list(props)).map(VaultedGithubGuests.shown),
    };
  }

  async add(props: {
    userId: string;
    organization: string;
    token: string;
  }): Promise<GithubGuest> {
    this.throttle.attempt({ userId: props.userId });
    const inspected = await this.inspect(props);
    VaultedGithubGuests.require({ inspected });

    const held = await this.vault.hold({
      userId: props.userId,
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
    return VaultedGithubGuests.shown(held);
  }

  async remove(props: {
    userId: string;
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

  /** Refuses a token that isn't a fine-grained one made for the organization, or that could write. */
  private static require(props: { inspected: InspectedGuestToken }): void {
    const { inspected } = props;
    const { login } = inspected.organization;
    if (!inspected.fineGrained) {
      throw new GithubGuestRefusedError({
        reason: 'not-fine-grained',
        message:
          'Dash needs a fine-grained personal access token, which GitHub limits to one organization and to the permissions you pick. A classic token can reach far more than Dash reads.',
      });
    }
    if (!inspected.ownedByOrganization) {
      throw new GithubGuestRefusedError({
        reason: 'wrong-organization',
        message: `That token doesn’t reach private repositories of ${login}. Create it with ${login} as the resource owner and give it access to the repositories you work in.`,
      });
    }
    if (inspected.canWrite) {
      throw new GithubGuestRefusedError({
        reason: 'writable',
        message:
          'That token can write issues, pull requests or code. Dash only reads, so create it with read-only permissions only. Dash can’t check other permissions, such as Actions, Administration, Workflows or Secrets, so leave them unset.',
      });
    }
  }

  private static shown(held: HeldGithubGuest): GithubGuest {
    return {
      id: held.connectionId,
      organization: held.organization,
      viewerLogin: held.viewerLogin,
      token: { set: true, lastFour: held.lastFour },
      expiresAt: held.expiresAt,
      checkedAt: held.checkedAt,
      connectedAt: held.connectedAt,
    };
  }
}
