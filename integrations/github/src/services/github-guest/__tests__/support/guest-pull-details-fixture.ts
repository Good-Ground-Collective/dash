import {
  GuestTokenRejectedError,
  GuestTokenUnavailableError,
  PullRequestForbiddenError,
  PullRequestNotFoundError,
  TrackerRateLimitedError,
} from '@dash/integrations-core';

import {
  FakeGuestGithub,
  type GuestJson,
  type GuestReply,
} from '#src/__tests__/support/fake-guest-github.ts';
import { FakeGithubGraphql } from '#src/__tests__/support/fake-github-graphql.ts';
import type { GithubJson } from '#src/__tests__/support/fake-github.ts';
import type { GraphqlHttpReply } from '#src/__tests__/support/graphql-http-reply.ts';
import { EtagGithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';
import { GithubGuestGraphql } from '#src/services/github-guest/github-guest-graphql.ts';
import { GithubGuestPullDetails } from '#src/services/github-guest/github-guest-pull-details.ts';

const connectionId = '5b0e4d1c-0000-4000-8000-000000000001';
export const guestToken = 'github_pat_acme_widgets_fake';
export const repoPath = '/repos/acme-widgets/storefront';
export const pullPath = `${repoPath}/pulls/7`;
export const commentsPath = `${repoPath}/issues/7/comments`;
export const reviewsPath = `${repoPath}/pulls/7/reviews`;
export const requestedPath = `${repoPath}/pulls/7/requested_reviewers`;

const rateLimited = {
  status: 403,
  headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '4102444800' },
  body: { message: 'API rate limit exceeded' },
} satisfies GuestReply;

export const guestFailures = {
  rejected: { status: 401, body: { message: 'Bad credentials' } },
  forbidden: { status: 403, body: { message: 'Forbidden' } },
  missing: { status: 404, body: { message: 'Not Found' } },
  rateLimited,
  unavailable: { status: 502, body: { message: 'Bad gateway' } },
} satisfies Record<string, GuestReply>;

/** Each way GitHub refuses a guest read, with the error a caller sees for it. */
export const guestRefusals = [
  {
    name: 'a 401',
    reply: guestFailures.rejected,
    error: GuestTokenRejectedError,
  },
  {
    name: 'a 404',
    reply: guestFailures.missing,
    error: PullRequestNotFoundError,
  },
  {
    name: 'a 403',
    reply: guestFailures.forbidden,
    error: PullRequestForbiddenError,
  },
  {
    name: 'a spent budget',
    reply: guestFailures.rateLimited,
    error: TrackerRateLimitedError,
  },
  {
    name: 'a 5xx',
    reply: guestFailures.unavailable,
    error: GuestTokenUnavailableError,
  },
];

/** A guest read of pull request 7 of `acme-widgets/storefront`, with GitHub answering an empty pull request unless a test routes otherwise. */
export class GuestPullDetailsFixture {
  readonly github = new FakeGuestGithub();
  readonly graphql = new FakeGithubGraphql();
  readonly details = new GithubGuestPullDetails({
    reads: new EtagGithubConditionalReads({ transport: this.github.transport }),
    graphql: new GithubGuestGraphql({ request: this.graphql.request() }),
  });

  constructor() {
    this.answer({
      path: pullPath,
      reply: { body: { body: '', body_html: '' } },
    })
      .answer({ path: commentsPath, reply: { body: [] } })
      .answer({ path: reviewsPath, reply: { body: [] } })
      .answer({
        path: requestedPath,
        reply: { body: { users: [], teams: [] } },
      })
      .closingIssues(GuestPullDetailsFixture.connection([]));
  }

  answer(props: { path: string; reply: GuestReply }): this {
    this.github.on({ method: 'GET', path: props.path, reply: props.reply });
    return this;
  }

  /** `path` answers 200 with `body` and no extra headers. */
  answerBody(path: string, body: GithubJson): this {
    return this.answer({ path, reply: { body } });
  }

  /** Every route of the pull request refuses the same way. */
  refuseEverything(reply: GuestReply): this {
    return [pullPath, commentsPath, reviewsPath, requestedPath].reduce<this>(
      (fixture, path) => fixture.answer({ path, reply }),
      this,
    );
  }

  /** The closing-issues query answers `connection` for the pull request. */
  closingIssues(connection: GithubJson): this {
    return this.graphqlAnswer({
      data: {
        repository: { pullRequest: { closingIssuesReferences: connection } },
      },
    });
  }

  graphqlAnswer(reply: GithubJson | GraphqlHttpReply): this {
    this.graphql.on({
      operation: 'DashGuestClosingIssues',
      reply: () => reply,
    });
    return this;
  }

  /** The `page` of each GET to `path`, in the order they were sent. */
  pagesRead(path: string): string[] {
    return this.github
      .callsTo({ method: 'GET', path })
      .map(({ query }) => query.get('page') ?? '');
  }

  read() {
    return this.details.read({
      connectionId,
      token: guestToken,
      repository: 'acme-widgets/storefront',
      number: 7,
    });
  }

  /** Comments numbered 1 to `count`, served oldest first a hundred to a page with a `link` header naming the last page. */
  pagedComments(count: number, etag?: string): this {
    const all = Array.from({ length: count }, (_, index) =>
      GuestPullDetailsFixture.comment(index + 1),
    );
    const lastPage = Math.ceil(count / 100);
    this.github.on({
      method: 'GET',
      path: commentsPath,
      reply: (call) => {
        const page = Number(call.query.get('page'));
        const headers: Record<string, string> = {};
        if (etag !== undefined) {
          headers['etag'] = `${etag}-${String(page)}`;
        }
        if (lastPage > 1) {
          headers['link'] =
            `<https://api.github.com/repositories/1/issues/7/comments?per_page=100&page=${String(lastPage)}>; rel="last"`;
        }
        return { body: all.slice((page - 1) * 100, page * 100), headers };
      },
    });
    return this;
  }

  /** The `reviews` served oldest first a hundred to a page with a `link` header naming the last page. */
  pagedReviews(
    reviews: GuestJson[],
    refusal?: { page: number; reply: GuestReply },
  ): this {
    const lastPage = Math.ceil(reviews.length / 100);
    this.github.on({
      method: 'GET',
      path: reviewsPath,
      reply: (call) => {
        const page = Number(call.query.get('page'));
        if (refusal?.page === page) {
          return refusal.reply;
        }

        return {
          body: reviews.slice((page - 1) * 100, page * 100),
          headers:
            lastPage > 1
              ? {
                  link: `<https://api.github.com/repositories/1/pulls/7/reviews?per_page=100&page=${String(lastPage)}>; rel="last"`,
                }
              : {},
        };
      },
    });
    return this;
  }

  /** `count` comment-only reviews, each by a different person. */
  static commentReviews(count: number): GuestJson[] {
    return Array.from({ length: count }, (_, index) =>
      GuestPullDetailsFixture.review({
        user: `reviewer-${String(index)}`,
        state: 'COMMENTED',
        at: '2026-12-01T11:00:00Z',
      }),
    );
  }

  static connection(
    nodes: GithubJson[],
    totalCount = nodes.length,
  ): GithubJson {
    return { totalCount, nodes };
  }

  static issue(number: number, repository = 'acme-widgets/storefront') {
    return {
      number,
      title: `Issue ${String(number)}`,
      url: `https://github.com/${repository}/issues/${String(number)}`,
      repository: { nameWithOwner: repository },
    };
  }

  static person(login: string): GuestJson {
    return {
      login,
      avatar_url: `https://avatars.githubusercontent.com/${login}`,
    };
  }

  static comment(
    number: number,
    overrides: Record<string, GuestJson> = {},
  ): GuestJson {
    return {
      html_url: `https://github.com/acme-widgets/storefront/pull/7#issuecomment-${String(number)}`,
      user: GuestPullDetailsFixture.person('grace-example'),
      body: `comment ${String(number)}`,
      body_html: `<p>comment ${String(number)}</p>`,
      created_at: '2026-12-01T10:00:00Z',
      ...overrides,
    };
  }

  static review(props: {
    user: string | null;
    state: string;
    at: string | null;
    body?: string | null;
  }): GuestJson {
    return {
      html_url: 'https://github.com/acme-widgets/storefront/pull/7#review',
      user:
        props.user === null ? null : GuestPullDetailsFixture.person(props.user),
      state: props.state,
      body: props.body ?? 'Looks fine',
      body_html: `<p>${props.body ?? 'Looks fine'}</p>`,
      submitted_at: props.at,
      commit_id: 'c0ffee2',
    };
  }
}
