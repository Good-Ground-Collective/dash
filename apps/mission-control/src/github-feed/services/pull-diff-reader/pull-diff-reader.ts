import {
  type GuestPullRequestDiffReader,
  guestPullRequestDiffCapability,
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
  type IntegrationRegistry,
  PullRequestForbiddenError as ProviderForbiddenError,
  PullRequestNotFoundError as ProviderNotFoundError,
  PullRequestRateLimitedError as ProviderRateLimitedError,
  type PullRequestDiff,
  pullRequestDiffCapability,
  type PullRequestDiffReader,
  TrackerRateLimitedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';
import {
  PullRequestForbiddenError,
  PullRequestGuestTokenRejectedError,
  PullRequestGuestTokenUnreadableError,
  PullRequestRateLimitedError,
  PullRequestUnavailableError,
  PullRequestUnknownError,
} from '#src/github-feed/errors.ts';
import type { PullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';

/** A pull request's changed files, with where it was read and the head commit they were read at. */
export interface PullDiffRead {
  target: PullRequestTarget;
  diff: PullRequestDiff;
}

export interface PullDiffReader {
  /** Reads at most `maxBytes` of patch text. Rejects as `PullDetailsReader` does: `PullRequestUnknownError` for a pull request outside the person's connections or one GitHub no longer has, `PullRequestForbiddenError`, `PullRequestRateLimitedError`, `PullRequestUnavailableError`, and the guest token errors when a guest connection's token can't be used. */
  read(props: {
    userId: string;
    nodeId: string;
    maxBytes: number;
  }): Promise<PullDiffRead>;
}

const registryPullDiffReaderPropsSchema = z.object({
  targets: z.custom<PullDetailsRepository>(),
  owned: z
    .custom<PullRequestDiffReader>()
    .nullable()
    .describe('Null when the GitHub App is not configured.'),
  guest: z
    .custom<GuestPullRequestDiffReader>()
    .nullable()
    .describe('Null when GitHub offers no guest read.'),
  guestTokens: z
    .custom<Pick<GithubGuestVault, 'open'>>()
    .nullable()
    .describe('Null leaves guest connections unread.'),
});

/**
 * A pull request's diff, read from GitHub on demand. Only pull requests one of the person's
 * own unsuspended connections reaches are read, through an owned connection when one reaches
 * it and otherwise through the guest token. Nothing is held between reads, since a picker
 * reads each pull request once per run; callers pin the diff to the `headSha` of the
 * target they get back.
 */
export class RegistryPullDiffReader implements PullDiffReader {
  private readonly targets: PullDetailsRepository;
  private readonly owned: PullRequestDiffReader | null;
  private readonly guest: GuestPullRequestDiffReader | null;
  private readonly guestTokens: Pick<GithubGuestVault, 'open'> | null;

  constructor(props: z.input<typeof registryPullDiffReaderPropsSchema>) {
    const valid = registryPullDiffReaderPropsSchema.parse(props);
    this.targets = valid.targets;
    this.owned = valid.owned;
    this.guest = valid.guest;
    this.guestTokens = valid.guestTokens;
  }

  async read(props: {
    userId: string;
    nodeId: string;
    maxBytes: number;
  }): Promise<PullDiffRead> {
    const target = await this.targets.pullRequestFor({
      connectedBy: props.userId,
      nodeId: props.nodeId,
    });
    if (target === null) {
      throw new PullRequestUnknownError({ id: props.nodeId });
    }

    try {
      const diff = await this.readFromGithub({ target, ...props });
      return { target, diff };
    } catch (error) {
      if (error instanceof ProviderNotFoundError) {
        throw new PullRequestUnknownError({ id: props.nodeId });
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

  private async readFromGithub(props: {
    target: PullRequestTarget;
    nodeId: string;
    maxBytes: number;
  }): Promise<PullRequestDiff> {
    const { target, nodeId, maxBytes } = props;
    const { repository, number } = target;
    if (target.kind === 'owned') {
      if (this.owned === null || target.installationId === null) {
        throw new PullRequestUnknownError({ id: nodeId });
      }
      return this.owned.read({
        installationId: target.installationId,
        repository,
        number,
        maxBytes,
      });
    }

    if (this.guest === null || this.guestTokens === null) {
      throw new PullRequestUnknownError({ id: nodeId });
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
      maxBytes,
    });
  }

  static fromRegistry(props: {
    registry: IntegrationRegistry;
    targets: PullDetailsRepository;
    guestTokens: Pick<GithubGuestVault, 'open'> | null;
  }): RegistryPullDiffReader {
    const github = ({ integration }: { integration: { provider: string } }) =>
      integration.provider === 'github';
    return new RegistryPullDiffReader({
      targets: props.targets,
      owned:
        props.registry.offering(pullRequestDiffCapability).find(github)
          ?.implementation ?? null,
      guest:
        props.registry.offering(guestPullRequestDiffCapability).find(github)
          ?.implementation ?? null,
      guestTokens: props.guestTokens,
    });
  }
}
