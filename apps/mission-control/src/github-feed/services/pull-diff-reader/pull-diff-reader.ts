import {
  type GuestPullRequestDiffReader,
  guestPullRequestDiffCapability,
  type IntegrationRegistry,
  type PullRequestDiff,
  pullRequestDiffCapability,
  type PullRequestDiffReader,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { PullRequestTarget } from '#src/github-feed/contracts/pull-details/pull-request-target.ts';
import { PullRequestUnknownError } from '#src/github-feed/errors.ts';
import type { PullDetailsRepository } from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import { PullGithubReads } from '#src/github-feed/services/pull-github-reads/pull-github-reads.ts';

/** A pull request's changed files, with where it was read. `diff.headSha` is the head commit the provider reported when the files were read, and the one to pin them to; `target.headSha` is what Dash stored from its last sync and may lag behind it. */
export interface PullDiffRead {
  target: PullRequestTarget;
  diff: PullRequestDiff;
}

export interface PullDiffReader {
  /** Reads at most `maxBytes` of patch text. Rejects as `PullDetailsReader` does: `PullRequestUnknownError` for a pull request outside the workspace's connections or one GitHub no longer has, `PullRequestForbiddenError`, `PullRequestRateLimitedError`, `PullRequestUnavailableError`, and the guest token errors when a guest connection's token can't be used. */
  read(props: {
    workspaceId: string;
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
 * A pull request's diff, read from GitHub on demand. Only pull requests one of the workspace's
 * unsuspended connections reaches are read, through the reader's own connection when one
 * reaches it and otherwise an owned one first. The token of a guest connection whose maker
 * has left the workspace is never used. Nothing is held between reads, since a picker
 * reads each pull request once per run; callers pin the diff to its own
 * `headSha`, the provider's, and not to the stored `headSha` of the target they get back.
 */
export class RegistryPullDiffReader implements PullDiffReader {
  private readonly targets: PullDetailsRepository;
  private readonly reads: PullGithubReads<
    PullRequestDiffReader,
    GuestPullRequestDiffReader
  >;

  constructor(props: z.input<typeof registryPullDiffReaderPropsSchema>) {
    const valid = registryPullDiffReaderPropsSchema.parse(props);
    this.targets = valid.targets;
    this.reads = new PullGithubReads({
      owned: valid.owned,
      guest: valid.guest,
      guestTokens: valid.guestTokens,
    });
  }

  async read(props: {
    workspaceId: string;
    userId: string;
    nodeId: string;
    maxBytes: number;
  }): Promise<PullDiffRead> {
    const target = await this.targets.pullRequestFor({
      workspaceId: props.workspaceId,
      userId: props.userId,
      nodeId: props.nodeId,
      skipsDepartedGuests: true,
    });
    if (target === null) {
      throw new PullRequestUnknownError({ id: props.nodeId });
    }

    const diff = await this.reads.read({
      target,
      id: props.nodeId,
      owned: (reader, installationId) =>
        reader.read({
          installationId,
          repository: target.repository,
          number: target.number,
          maxBytes: props.maxBytes,
        }),
      guest: (reader, guest) =>
        reader.read({
          ...guest,
          repository: target.repository,
          number: target.number,
          maxBytes: props.maxBytes,
        }),
    });
    return { target, diff };
  }

  static fromRegistry(props: {
    registry: IntegrationRegistry;
    targets: PullDetailsRepository;
    guestTokens: Pick<GithubGuestVault, 'open'> | null;
  }): RegistryPullDiffReader {
    return new RegistryPullDiffReader({
      targets: props.targets,
      owned: PullGithubReads.github({
        registry: props.registry,
        capability: pullRequestDiffCapability,
      }),
      guest: PullGithubReads.github({
        registry: props.registry,
        capability: guestPullRequestDiffCapability,
      }),
      guestTokens: props.guestTokens,
    });
  }
}
