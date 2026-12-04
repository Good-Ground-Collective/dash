import type { PullRequestReviewSubmission } from '@dash/integrations-core';
import { request } from '@octokit/request';
import { z } from 'zod';

import { GithubPullReview } from '#src/services/github-pull-review/github-pull-review.ts';

export const reviewsPath = '/repos/acme-labs/api/pulls/7/reviews';
export const headSha = 'a'.repeat(40);

export const postedReview = {
  id: 90_001,
  state: 'APPROVED',
  html_url: 'https://github.com/acme-labs/api/pull/7#pullrequestreview-90001',
  submitted_at: '2026-12-03T09:30:00Z',
};

export const submission: PullRequestReviewSubmission = {
  accessToken: 'ghu_ada_example',
  repository: 'acme-labs/api',
  number: 7,
  event: 'APPROVE',
  commitSha: headSha,
};

const postedBodySchema = z.record(z.string(), z.string());

interface ReviewsAnswer {
  status: number;
  body: {
    message?: string;
    errors?: (string | { message: string })[];
    id?: number;
    state?: string;
    html_url?: string;
    submitted_at?: string;
  };
  headers?: Record<string, string>;
}

interface RecordedPost {
  method: string;
  path: string;
  authorization: string | null;
  body: Record<string, string>;
}

/** Stands in for api.github.com's review endpoint behind an injected `@octokit/request`, answering every post the same way. */
export class FakeGithubReviews {
  readonly posts: RecordedPost[] = [];
  private readonly answer: ReviewsAnswer;

  constructor(answer: ReviewsAnswer) {
    this.answer = answer;
  }

  writer(): GithubPullReview {
    return new GithubPullReview({
      request: request.defaults({
        request: {
          fetch: async (input: string | URL, init: RequestInit) =>
            this.reply({ url: new URL(input), init }),
        },
      }),
    });
  }

  private reply(props: { url: URL; init: RequestInit }): Response {
    const { url, init } = props;
    this.posts.push({
      method: init.method ?? 'GET',
      path: url.pathname,
      authorization: new Headers(init.headers).get('authorization'),
      body: postedBodySchema.parse(JSON.parse(String(init.body ?? '{}'))),
    });
    return Response.json(this.answer.body, {
      status: this.answer.status,
      headers: this.answer.headers ?? {},
    });
  }

  static ok(): FakeGithubReviews {
    return new FakeGithubReviews({ status: 200, body: postedReview });
  }

  /** What the person’s post rejects with when GitHub answers `answer`. */
  static async failureOf(
    status: number,
    body: ReviewsAnswer['body'],
    headers: Record<string, string> = {},
  ): Promise<Error> {
    const reviews = new FakeGithubReviews({ status, body, headers });
    const failure = await reviews
      .writer()
      .submit(submission)
      .then(
        () => null,
        (error: Error) => error,
      );
    if (failure === null) {
      throw new Error('The post was expected to be refused');
    }
    return failure;
  }
}
