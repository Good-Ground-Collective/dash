import type {
  ActivityRelease,
  ActivityReleaseRead,
  ActivityRepository,
  GuestActivityQuery,
} from '@dash/integrations-core';
import { z } from 'zod';

import { githubReleaseCount } from '#src/contracts/github-activity-queries.ts';
import {
  type GithubGuestRelease,
  githubGuestReleasesSchema,
} from '#src/contracts/github-guest/github-guest-release-response.ts';
import { UnreadableDefaultBranch } from '#src/services/github-guest/default-branches/unreadable-default-branch.ts';
import type { GithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';

/** The most repositories whose releases one read looks at, so a busy account cannot spend the token's rate limit on releases. */
export const releaseRepositoryCap = 30;

const githubGuestReleasesPropsSchema = z.object({
  reads: z.custom<GithubConditionalReads>(),
});

/** The releases published since the query's `since`, and for each repository read how far back it saw. `truncated` is true when more repositories were candidates than the cap allows. */
export interface ReleasesRead {
  releases: ActivityRelease[];
  releaseReads: ActivityReleaseRead[];
  truncated: boolean;
}

/** Reads the recent releases of the repositories a person's activity touched, with their own token. */
export interface GuestReleases {
  /** Reads nothing when the query has no `since`. `repositories` come in the order worth reading first. */
  read(props: {
    query: GuestActivityQuery;
    repositories: readonly ActivityRepository[];
  }): Promise<ReleasesRead>;
}

/**
 * Reads the newest {@link githubReleaseCount} releases of each repository, as an installation
 * does, so a release published recently from one created before them is missed until the
 * repository has fewer. Archived repositories and names GitHub would not show are never read,
 * and neither is any past {@link releaseRepositoryCap}. A repository whose releases the token
 * cannot read is left out of the reads, so what is stored for it is kept rather than taken for
 * deleted.
 */
export class GithubGuestReleases implements GuestReleases {
  private readonly reads: GithubConditionalReads;

  constructor(props: z.input<typeof githubGuestReleasesPropsSchema>) {
    this.reads = githubGuestReleasesPropsSchema.parse(props).reads;
  }

  async read(props: {
    query: GuestActivityQuery;
    repositories: readonly ActivityRepository[];
  }): Promise<ReleasesRead> {
    const { query } = props;
    const read: ReleasesRead = {
      releases: [],
      releaseReads: [],
      truncated: false,
    };
    if (query.since === undefined) {
      return read;
    }

    const since = new Date(query.since).getTime();
    const candidates = GithubGuestReleases.candidates(props.repositories);
    read.truncated = candidates.length > releaseRepositoryCap;

    for (const repository of candidates.slice(0, releaseRepositoryCap)) {
      const [owner = '', repo = ''] = repository.fullName.split('/');
      const answer = await this.reads.getOrNothing({
        scope: query.connectionId,
        route: 'GET /repos/{owner}/{repo}/releases',
        parameters: { owner, repo, per_page: githubReleaseCount },
        token: query.token,
        schema: githubGuestReleasesSchema,
      });
      if (answer !== null) {
        read.releaseReads.push(
          GithubGuestReleases.releaseRead({
            repository,
            returned: answer.data,
          }),
        );
        read.releases.push(
          ...answer.data.flatMap((release) =>
            GithubGuestReleases.published({ release, repository, since }),
          ),
        );
      }
    }
    return read;
  }

  private static candidates(
    repositories: readonly ActivityRepository[],
  ): ActivityRepository[] {
    return [
      ...new Map(
        repositories
          .filter(
            (repository) =>
              !repository.archived &&
              !UnreadableDefaultBranch.isUnseen(repository),
          )
          .map((repository) => [repository.externalId, repository]),
      ).values(),
    ];
  }

  private static releaseRead(props: {
    repository: ActivityRepository;
    returned: readonly GithubGuestRelease[];
  }): ActivityReleaseRead {
    const oldest = props.returned
      .map(({ createdAt }) => createdAt)
      .toSorted((left, right) => Date.parse(left) - Date.parse(right))[0];
    return {
      repositoryId: props.repository.externalId,
      exhaustive: props.returned.length < githubReleaseCount,
      returnedIds: props.returned.map(({ nodeId }) => nodeId),
      oldestCreatedAt: oldest ?? null,
    };
  }

  /** Nothing for a draft or a release published before `since`. */
  private static published(props: {
    release: GithubGuestRelease;
    repository: ActivityRepository;
    since: number;
  }): ActivityRelease[] {
    const { release } = props;
    if (
      release.draft ||
      release.publishedAt === null ||
      Date.parse(release.publishedAt) < props.since
    ) {
      return [];
    }
    return [
      {
        provider: 'github',
        externalId: release.nodeId,
        url: release.url,
        repositoryId: props.repository.externalId,
        tagName: release.tagName,
        name: release.name,
        author: release.author,
        authorAvatarUrl: release.authorAvatarUrl,
        prerelease: release.prerelease,
        createdAt: release.createdAt,
        publishedAt: release.publishedAt,
      },
    ];
  }
}
