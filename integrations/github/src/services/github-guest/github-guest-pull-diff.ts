import {
  type GuestPullRequestDiffQuery,
  guestPullRequestDiffQuerySchema,
  type GuestPullRequestDiffReader,
  PullRequestForbiddenError,
  PullRequestHeadMovedError,
  PullRequestNotFoundError,
  type PullRequestDiff,
} from '@dash/integrations-core';
import { z } from 'zod';

import { githubErrorStatusSchema } from '#src/contracts/github-error-status/github-error-status.ts';
import { githubLastPageSchema } from '#src/contracts/github-guest/github-response-headers.ts';
import {
  GithubPullDiffRecords,
  githubPullFilesLimit,
  githubPullFilesPageSize,
} from '#src/contracts/github-pull-diff/github-pull-diff-records.ts';
import {
  GithubPullFilePages,
  type GithubPullFilesPage,
} from '#src/contracts/github-pull-diff/github-pull-file-pages.ts';
import { githubPullFilesSchema } from '#src/contracts/github-pull-diff/github-pull-files-response.ts';
import { githubPullHeadSchema } from '#src/contracts/github-pull-diff/github-pull-head-response.ts';
import type { GithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';

/** A full read of one pull request: the pull request itself and its 30 pages of files. Remembering this many answers lets the next read of it be conditional while bounding what is kept. */
export const guestPullDiffRememberedAnswers =
  githubPullFilesLimit / githubPullFilesPageSize + 1;

const githubGuestPullDiffPropsSchema = z.object({
  reads: z.custom<GithubConditionalReads>(),
});

/**
 * A pull request's changed files as hunks, read with a person's own token and rejecting as
 * `GuestPullRequestDiffReader` says. The head commit and each page of
 * `GET /repos/{owner}/{repo}/pulls/{pull_number}/files` are conditional GETs, a hundred
 * files to a page, read one at a time and only while no patch has been cut by `maxBytes`
 * and GitHub's 30th page is not passed. `reads` remembers every page it is asked for, and
 * the cap bounds only what is kept as hunks, not those pages, so give this reader its own
 * `reads` holding `guestPullDiffRememberedAnswers`, which keeps one full read of a pull
 * request and evicts the oldest answers beyond that.
 */
export class GithubGuestPullDiff implements GuestPullRequestDiffReader {
  private readonly reads: GithubConditionalReads;

  constructor(props: z.input<typeof githubGuestPullDiffPropsSchema>) {
    this.reads = githubGuestPullDiffPropsSchema.parse(props).reads;
  }

  async read(query: GuestPullRequestDiffQuery): Promise<PullRequestDiff> {
    const parsed = guestPullRequestDiffQuerySchema.parse(query);

    const { headSha, pages } = await GithubGuestPullDiff.guarded(
      parsed,
      async () => {
        const headSha = await this.headOf(parsed);
        const pages = await GithubPullFilePages.read({
          page: (number) => this.page({ query: parsed, number }),
          maxBytes: parsed.maxBytes,
        });
        if ((await this.headOf(parsed)) !== headSha) {
          throw new PullRequestHeadMovedError(parsed);
        }
        return { headSha, pages };
      },
    );

    return {
      headSha,
      ...GithubPullDiffRecords.diff({ pages, maxBytes: parsed.maxBytes }),
    };
  }

  private async headOf(query: GuestPullRequestDiffQuery): Promise<string> {
    const [owner = '', repo = ''] = query.repository.split('/');
    const { data } = await this.reads.get({
      scope: query.connectionId,
      route: 'GET /repos/{owner}/{repo}/pulls/{pull_number}',
      parameters: { owner, repo, pull_number: query.number },
      token: query.token,
      schema: githubPullHeadSchema,
    });
    return data;
  }

  private async page(props: {
    query: GuestPullRequestDiffQuery;
    number: number;
  }): Promise<GithubPullFilesPage> {
    const { query } = props;
    const [owner = '', repo = ''] = query.repository.split('/');
    const { data, headers } = await this.reads.get({
      scope: query.connectionId,
      route: 'GET /repos/{owner}/{repo}/pulls/{pull_number}/files',
      parameters: {
        owner,
        repo,
        pull_number: query.number,
        per_page: githubPullFilesPageSize,
        page: props.number,
      },
      token: query.token,
      schema: githubPullFilesSchema,
    });
    return {
      files: data,
      lastPage: githubLastPageSchema.safeParse(headers['link']).data ?? 1,
    };
  }

  /** A 403 is the token lacking the permission, and a 404 a pull request the token cannot see. Rate limiting, a rejected token and an unavailable GitHub arrive already translated, and any other failure passes through. */
  private static async guarded<T>(
    query: GuestPullRequestDiffQuery,
    read: () => Promise<T>,
  ): Promise<T> {
    try {
      return await read();
    } catch (error) {
      const status = githubErrorStatusSchema.safeParse(error).data?.status;
      if (status === 404) {
        throw new PullRequestNotFoundError(query);
      }
      if (status === 403) {
        throw new PullRequestForbiddenError({
          repository: query.repository,
          cause: error,
        });
      }
      throw error;
    }
  }
}
