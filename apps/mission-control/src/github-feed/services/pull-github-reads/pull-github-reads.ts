import type { Capability, IntegrationRegistry } from '@dash/integrations-core';

import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';
import {
  PullRequestGuestTokenUnreadableError,
  PullRequestUnknownError,
} from '#src/github-feed/errors.ts';
import { PullReadFailures } from '#src/github-feed/services/pull-read-failures/pull-read-failures.ts';

/**
 * Reads one pull request from GitHub for whichever connection reaches it: an owned
 * connection through its installation, otherwise a guest connection through its opened
 * token. A reader or token vault that isn't there leaves the pull request unknown, a token
 * that can't be opened is unreadable, and a provider's refusal arrives as Mission Control's
 * own error.
 */
export class PullGithubReads<Owned extends object, Guest extends object> {
  private readonly owned: Owned | null;
  private readonly guest: Guest | null;
  private readonly guestTokens: Pick<GithubGuestVault, 'open'> | null;

  constructor(props: {
    owned: Owned | null;
    guest: Guest | null;
    guestTokens: Pick<GithubGuestVault, 'open'> | null;
  }) {
    this.owned = props.owned;
    this.guest = props.guest;
    this.guestTokens = props.guestTokens;
  }

  async read<T>(props: {
    target: PullRequestTarget;
    id: string;
    owned: (reader: Owned, installationId: string) => Promise<T>;
    guest: (
      reader: Guest,
      credential: { connectionId: string; token: string },
    ) => Promise<T>;
  }): Promise<T> {
    try {
      return await this.route(props);
    } catch (error) {
      return PullReadFailures.translate({ error, id: props.id });
    }
  }

  private async route<T>(props: {
    target: PullRequestTarget;
    id: string;
    owned: (reader: Owned, installationId: string) => Promise<T>;
    guest: (
      reader: Guest,
      credential: { connectionId: string; token: string },
    ) => Promise<T>;
  }): Promise<T> {
    const { target, id } = props;
    if (target.kind === 'owned') {
      if (this.owned === null || target.installationId === null) {
        throw new PullRequestUnknownError({ id });
      }
      return props.owned(this.owned, target.installationId);
    }

    if (this.guest === null || this.guestTokens === null) {
      throw new PullRequestUnknownError({ id });
    }
    const opened = await this.guestTokens.open({
      connectionId: target.connectionId,
    });
    if (opened === null) {
      throw new PullRequestGuestTokenUnreadableError();
    }
    return props.guest(this.guest, {
      connectionId: target.connectionId,
      token: opened.token,
    });
  }

  /** The GitHub implementation of `capability`, or null when none is registered. */
  static github<T extends object>(props: {
    registry: IntegrationRegistry;
    capability: Capability<T>;
  }): T | null {
    return (
      props.registry
        .offering(props.capability)
        .find(({ integration }) => integration.provider === 'github')
        ?.implementation ?? null
    );
  }
}
