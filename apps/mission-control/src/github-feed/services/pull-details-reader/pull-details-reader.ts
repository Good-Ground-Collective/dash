import {
  type GuestPullRequestDetailsReader,
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
  PullRequestForbiddenError as ProviderForbiddenError,
  PullRequestNotFoundError as ProviderNotFoundError,
  PullRequestRateLimitedError as ProviderRateLimitedError,
  type PullRequestDetails,
  type PullRequestDetailsReader,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { PullDetails } from '#src/github-feed/contracts/pull-details.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-request-target.ts';
import {
  PullRequestForbiddenError,
  PullRequestGuestTokenRejectedError,
  PullRequestGuestTokenUnreadableError,
  PullRequestRateLimitedError,
  PullRequestUnavailableError,
  PullRequestUnknownError,
} from '#src/github-feed/errors.ts';
import type { PullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import { PullDetailsCache } from '#src/github-feed/services/pull-details-reader/pull-details-cache.ts';

export interface PullDetailsReader {
  /** Rejects with `PullRequestUnknownError` for a pull request outside the person's connections or one GitHub no longer has, `PullRequestForbiddenError` when the connection may not read it, `PullRequestRateLimitedError` when GitHub is limiting it, `PullRequestUnavailableError` when GitHub can't be reached for a guest token, and the guest token errors when a guest connection's token can't be used. */
  read(props: { userId: string; id: string }): Promise<PullDetails>;
}

const cachedPullDetailsReaderPropsSchema = z.object({
  pulls: z.custom<PullDetailsRepository>(),
  owned: z
    .custom<PullRequestDetailsReader>()
    .nullable()
    .describe('Null when the GitHub App is not configured.'),
  guest: z
    .custom<GuestPullRequestDetailsReader>()
    .nullable()
    .describe('Null when GitHub offers no guest read.'),
  guestTokens: z
    .custom<Pick<GithubGuestVault, 'open'>>()
    .nullable()
    .describe('Null leaves guest connections unread.'),
});

/**
 * A pull request's conversation, reviewers and closing issues, read from GitHub when someone
 * opens it. Only pull requests one of the person's own unsuspended connections reaches are
 * read, through an owned connection when one reaches it, and every request is checked that
 * way even when the details are already held. Details are held for one minute by node id
 * alone, since nothing in them depends on who reads.
 */
export class CachedPullDetailsReader implements PullDetailsReader {
  private readonly pulls: PullDetailsRepository;
  private readonly owned: PullRequestDetailsReader | null;
  private readonly guest: GuestPullRequestDetailsReader | null;
  private readonly guestTokens: Pick<GithubGuestVault, 'open'> | null;
  private readonly cache = new PullDetailsCache();

  constructor(props: z.input<typeof cachedPullDetailsReaderPropsSchema>) {
    const valid = cachedPullDetailsReaderPropsSchema.parse(props);
    this.pulls = valid.pulls;
    this.owned = valid.owned;
    this.guest = valid.guest;
    this.guestTokens = valid.guestTokens;
  }

  async read(props: { userId: string; id: string }): Promise<PullDetails> {
    const target = await this.pulls.pullRequestFor({
      connectedBy: props.userId,
      nodeId: props.id,
    });
    if (target === null) {
      throw new PullRequestUnknownError({ id: props.id });
    }

    const connectionKind = target.kind === 'owned' ? 'owned' : 'guest';
    const held = this.cache.get(props.id);
    if (held !== null) {
      return { ...held, id: props.id, connectionKind };
    }

    try {
      const details = await this.fetch(target, props.id);
      this.cache.set({ id: props.id, details });
      return { ...details, id: props.id, connectionKind };
    } catch (error) {
      if (error instanceof ProviderNotFoundError) {
        throw new PullRequestUnknownError({ id: props.id });
      }
      if (error instanceof ProviderForbiddenError) {
        throw new PullRequestForbiddenError({ cause: error });
      }
      if (
        error instanceof ProviderRateLimitedError ||
        error instanceof TrackerRateLimitedError
      ) {
        throw new PullRequestRateLimitedError({ cause: error });
      }
      if (error instanceof GuestTokenRejectedError) {
        throw new PullRequestGuestTokenRejectedError({ cause: error });
      }
      if (error instanceof GuestTokenUnavailableError) {
        throw new PullRequestUnavailableError({ cause: error });
      }
      throw error;
    }
  }

  private async fetch(
    target: PullRequestTarget,
    id: string,
  ): Promise<PullRequestDetails> {
    const { repository, number } = target;
    if (target.kind === 'owned') {
      if (this.owned === null || target.installationId === null) {
        throw new PullRequestUnknownError({ id });
      }
      return this.owned.read({
        installationId: target.installationId,
        repository,
        number,
      });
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
    return this.guest.read({
      connectionId: target.connectionId,
      token: opened.token,
      repository,
      number,
    });
  }
}
