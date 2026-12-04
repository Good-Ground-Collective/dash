import {
  PullRequestForbiddenError,
  PullRequestHeadMovedError,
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
  githubPullFilesPageSize,
} from '#src/contracts/github-pull-diff/github-pull-diff-records.ts';
import {
  GithubPullFilePages,
  type GithubPullFilesPage,
} from '#src/contracts/github-pull-diff/github-pull-file-pages.ts';
import { githubPullFilesSchema } from '#src/contracts/github-pull-diff/github-pull-files-response.ts';
import { githubPullHeadSchema } from '#src/contracts/github-pull-diff/github-pull-head-response.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubRateLimitSignal } from '#src/services/github-graphql/github-rate-limit-signal.ts';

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
 * `GET /repos/{owner}/{repo}/pulls/{pull_number}/files`, a hundred files to a page, with the
 * head commit from `GET /repos/{owner}/{repo}/pulls/{pull_number}`. Reading stops once a
 * patch is cut by `maxBytes`, at the last page, or at GitHub's 30th page.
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

    const { headSha, pages } = await GithubPullDiff.guarded(
      parsed,
      async () => {
        const headSha = await this.headOf(call);
        const pages = await GithubPullFilePages.read({
          page: (number) => this.page({ call, number }),
          maxBytes: parsed.maxBytes,
        });
        if ((await this.headOf(call)) !== headSha) {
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

  private async headOf(call: PullFilesCall): Promise<string> {
    const { data } = await this.request(
      'GET /repos/{owner}/{repo}/pulls/{pull_number}',
      {
        headers: call.headers,
        owner: call.owner,
        repo: call.repo,
        pull_number: call.pullNumber,
      },
    );
    return githubPullHeadSchema.parse(data);
  }

  private async page(props: {
    call: PullFilesCall;
    number: number;
  }): Promise<GithubPullFilesPage> {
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
