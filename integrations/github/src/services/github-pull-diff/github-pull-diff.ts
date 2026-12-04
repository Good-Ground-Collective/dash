import {
  PullRequestForbiddenError,
  PullRequestNotFoundError,
  PullRequestRateLimitedError,
  type PullRequestDiff,
  type PullRequestDiffQuery,
  pullRequestDiffQuerySchema,
  type PullRequestDiffReader,
} from '@dash/integrations-core';
import { createAppAuth } from '@octokit/auth-app';
import { z } from 'zod';

import { githubAppConfigSchema } from '#src/contracts/github-app-config.ts';
import { githubFailureStatusSchema } from '#src/contracts/github-failure-status.ts';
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
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubRateLimitSignal } from '#src/services/github-graphql/github-rate-limit-signal.ts';

const lastReadablePage = githubPullFilesLimit / githubPullFilesPageSize;

const githubPullDiffPropsSchema = githubAppConfigSchema
  .pick({ appId: true, privateKey: true })
  .extend({
    request: z.custom<GithubRequest>((value) => value instanceof Function),
  });

interface PullFilesCall {
  headers: { authorization: string };
  owner: string;
  repo: string;
  pullNumber: number;
}

/**
 * A pull request's changed files as hunks, read as the App's installation from
 * `GET /repos/{owner}/{repo}/pulls/{pull_number}/files`, a hundred files to a page. Reading
 * stops once a patch is cut by `maxBytes`, at the last page, or at GitHub's 30th page.
 * Rejects as `PullRequestDiffReader` says: a 404 is a missing pull request, a 403 is the App
 * lacking the permission, and a 429, or a 403 that carries rate-limit headers, is GitHub
 * limiting the App.
 */
export class GithubPullDiff implements PullRequestDiffReader {
  private readonly request: GithubRequest;
  private readonly auth: ReturnType<typeof createAppAuth>;

  constructor(props: z.input<typeof githubPullDiffPropsSchema>) {
    const { appId, privateKey, request } =
      githubPullDiffPropsSchema.parse(props);
    this.request = request;
    this.auth = createAppAuth({ appId, privateKey, request });
  }

  async read(query: PullRequestDiffQuery): Promise<PullRequestDiff> {
    const parsed = pullRequestDiffQuerySchema.parse(query);
    const { token } = await this.auth({
      type: 'installation',
      installationId: parsed.installationId,
    });
    const [owner = '', repo = ''] = parsed.repository.split('/');
    const call = {
      headers: { authorization: `token ${token}` },
      owner,
      repo,
      pullNumber: parsed.number,
    };

    const pages = await GithubPullDiff.guarded(parsed, async () => {
      const first = await this.page({ call, number: 1 });
      return this.pagesAfter({
        call,
        maxBytes: parsed.maxBytes,
        pages: [first.files],
        lastPage: Math.min(first.lastPage, lastReadablePage),
      });
    });

    return GithubPullDiffRecords.diff({ pages, maxBytes: parsed.maxBytes });
  }

  private async page(props: {
    call: PullFilesCall;
    number: number;
  }): Promise<{ files: GithubPullFile[]; lastPage: number }> {
    const { call } = props;
    const { data, headers } = await this.request(
      'GET /repos/{owner}/{repo}/pulls/{pull_number}/files',
      {
        headers: call.headers,
        owner: call.owner,
        repo: call.repo,
        pull_number: call.pullNumber,
        per_page: githubPullFilesPageSize,
        page: props.number,
      },
    );
    return {
      files: githubPullFilesSchema.parse(data),
      lastPage: githubLastPageSchema.safeParse(headers.link).data ?? 1,
    };
  }

  /** Reads each following page only once the one before it is in and still within the cap. */
  private async pagesAfter(props: {
    call: PullFilesCall;
    maxBytes: number;
    pages: GithubPullFile[][];
    lastPage: number;
  }): Promise<GithubPullFile[][]> {
    const next = props.pages.length + 1;
    const { truncated } = GithubPullDiffRecords.diff(props);
    if (next > props.lastPage || truncated) {
      return props.pages;
    }

    const { files } = await this.page({ call: props.call, number: next });
    return this.pagesAfter({ ...props, pages: [...props.pages, files] });
  }

  /** A 404 from GitHub is a pull request it doesn't have, and a 403 is the App lacking the permission unless GitHub is rate-limiting it. Any other failure passes through. */
  private static async guarded<T>(
    query: PullRequestDiffQuery,
    read: () => Promise<T>,
  ): Promise<T> {
    try {
      return await read();
    } catch (error) {
      const resetAt = GithubRateLimitSignal.fromHttpError({
        thrown: error,
        now: new Date(),
      });
      if (resetAt !== null) {
        throw new PullRequestRateLimitedError({
          repository: query.repository,
          resetAt,
          cause: error,
        });
      }

      const status = githubFailureStatusSchema.safeParse(error);
      if (status.success && status.data.status === 404) {
        throw new PullRequestNotFoundError(query);
      }
      if (status.success && status.data.status === 403) {
        throw new PullRequestForbiddenError({
          repository: query.repository,
          cause: error,
        });
      }
      throw error;
    }
  }
}
