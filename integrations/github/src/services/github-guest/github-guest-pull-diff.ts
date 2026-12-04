import {
  type GuestPullRequestDiffQuery,
  guestPullRequestDiffQuerySchema,
  type GuestPullRequestDiffReader,
  PullRequestForbiddenError,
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
  type GithubPullFile,
  githubPullFilesSchema,
} from '#src/contracts/github-pull-diff/github-pull-files-response.ts';
import type { GithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';

const lastReadablePage = githubPullFilesLimit / githubPullFilesPageSize;

const githubGuestPullDiffPropsSchema = z.object({
  reads: z.custom<GithubConditionalReads>(),
});

/**
 * A pull request's changed files as hunks, read with a person's own token and rejecting as
 * `GuestPullRequestDiffReader` says. Each page of
 * `GET /repos/{owner}/{repo}/pulls/{pull_number}/files` is a conditional GET, a hundred
 * files to a page, read one at a time and only while no patch has been cut by `maxBytes`
 * and GitHub's 30th page is not passed. Remembered pages stay in memory, which the cap keeps small.
 */
export class GithubGuestPullDiff implements GuestPullRequestDiffReader {
  private readonly reads: GithubConditionalReads;

  constructor(props: z.input<typeof githubGuestPullDiffPropsSchema>) {
    this.reads = githubGuestPullDiffPropsSchema.parse(props).reads;
  }

  async read(query: GuestPullRequestDiffQuery): Promise<PullRequestDiff> {
    const parsed = guestPullRequestDiffQuerySchema.parse(query);

    const pages = await GithubGuestPullDiff.guarded(parsed, async () => {
      const first = await this.page({ query: parsed, number: 1 });
      return this.pagesAfter({
        query: parsed,
        pages: [first.files],
        lastPage: Math.min(first.lastPage, lastReadablePage),
      });
    });

    return GithubPullDiffRecords.diff({ pages, maxBytes: parsed.maxBytes });
  }

  private async page(props: {
    query: GuestPullRequestDiffQuery;
    number: number;
  }): Promise<{ files: GithubPullFile[]; lastPage: number }> {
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

  /** Reads each following page only once the one before it is in and still within the cap. */
  private async pagesAfter(props: {
    query: GuestPullRequestDiffQuery;
    pages: GithubPullFile[][];
    lastPage: number;
  }): Promise<GithubPullFile[][]> {
    const next = props.pages.length + 1;
    const { truncated } = GithubPullDiffRecords.diff({
      pages: props.pages,
      maxBytes: props.query.maxBytes,
    });
    if (next > props.lastPage || truncated) {
      return props.pages;
    }

    const { files } = await this.page({ query: props.query, number: next });
    return this.pagesAfter({ ...props, pages: [...props.pages, files] });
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
