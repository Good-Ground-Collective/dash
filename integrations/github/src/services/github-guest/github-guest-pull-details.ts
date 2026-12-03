import {
  type GuestPullRequestDetailsQuery,
  guestPullRequestDetailsQuerySchema,
  type GuestPullRequestDetailsReader,
  PullRequestForbiddenError,
  PullRequestNotFoundError,
  type PullRequestDetails,
  type PullRequestReview,
  type PullRequestReviewer,
} from '@dash/integrations-core';
import { z } from 'zod';

import { githubErrorStatusSchema } from '#src/contracts/github-error-status/github-error-status.ts';
import {
  githubGuestCommentsSchema,
  githubGuestPullRequestSchema,
  githubGuestRequestedReviewersSchema,
  githubGuestReviewsSchema,
} from '#src/contracts/github-guest/github-guest-pull-details-response.ts';
import { githubLastPageSchema } from '#src/contracts/github-guest/github-response-headers.ts';
import { githubPullDetailsConversationLimit } from '#src/contracts/github-pull-details/github-pull-details-query.ts';
import { GithubGraphqlError } from '#src/errors.ts';
import type { GithubConditionalReads } from '#src/services/github-guest/github-conditional-reads.ts';
import type { GuestGraphql } from '#src/services/github-guest/github-guest-graphql.ts';
import type { GithubGuestRoute } from '#src/services/github-guest/github-guest-transport.ts';

const pageSize = 100;

/** Asks GitHub for `body_html` beside the raw `body` on the pull request, its comments and its reviews. */
const fullBodyMediaType = 'application/vnd.github.full+json';

const githubGuestPullDetailsPropsSchema = z.object({
  reads: z.custom<GithubConditionalReads>(),
  graphql: z.custom<GuestGraphql>(),
});

/** A list as far as the read needed it, and whether GitHub has more of it than that. */
interface Newest<Item> {
  items: Item[];
  truncated: boolean;
}

/**
 * A pull request's description, conversation, reviewers and linked issues, read with a person's own
 * token and rejecting as `GuestPullRequestDetailsReader` says. The pull request read
 * (`GET /repos/{owner}/{repo}/pulls/{number}`), comments, reviews and
 * requested reviewers are conditional GETs, so what GitHub says has not changed costs none
 * of the token's rate limit. GitHub lists comments and reviews oldest first, 100 to a
 * page, so the newest 50 comments are on the last page, which is read too, with the page
 * before it when the last holds fewer than 50. Reviews are read from every page, since a
 * reviewer's latest stand may be on any of them, and the newest 50 are kept. An uncached
 * read of reviews costs one request per page, up to the last page, and a 304 replay costs
 * none of the token's rate limit. The issues the pull request closes come from
 * `GuestGraphql`, which spends GraphQL points on every read, so callers cache the details.
 */
export class GithubGuestPullDetails implements GuestPullRequestDetailsReader {
  private readonly reads: GithubConditionalReads;
  private readonly graphql: GuestGraphql;

  constructor(props: z.input<typeof githubGuestPullDetailsPropsSchema>) {
    const parsed = githubGuestPullDetailsPropsSchema.parse(props);
    this.reads = parsed.reads;
    this.graphql = parsed.graphql;
  }

  async read(query: GuestPullRequestDetailsQuery): Promise<PullRequestDetails> {
    const parsed = guestPullRequestDetailsQuerySchema.parse(query);
    const [owner = '', repo = ''] = parsed.repository.split('/');
    const target = { owner, repo, number: parsed.number };

    const [description, comments, reviews, requested, closing] =
      await GithubGuestPullDetails.guarded(parsed, async () =>
        Promise.all([
          this.description({ query: parsed, parameters: target }),
          this.newest({
            query: parsed,
            route: 'GET /repos/{owner}/{repo}/issues/{number}/comments',
            parameters: target,
            schema: githubGuestCommentsSchema,
          }),
          this.everyPage({
            query: parsed,
            route: 'GET /repos/{owner}/{repo}/pulls/{number}/reviews',
            parameters: target,
            schema: githubGuestReviewsSchema,
          }),
          this.requestedReviewers({ query: parsed, parameters: target }),
          this.graphql.closingIssues({
            token: parsed.token,
            repository: parsed.repository,
            number: parsed.number,
          }),
        ]),
      );
    if (closing === null) {
      throw new PullRequestNotFoundError(parsed);
    }

    return {
      description,
      comments: comments.items.slice(-githubPullDetailsConversationLimit),
      reviews: reviews.items.slice(-githubPullDetailsConversationLimit),
      reviewers: GithubGuestPullDetails.latestOpinionated(reviews.items),
      requestedReviewers: requested.items,
      closingIssues: closing.closingIssues,
      truncated: [comments, reviews, requested, closing].some(
        ({ truncated }) => truncated,
      ),
    };
  }

  private async description(props: {
    query: GuestPullRequestDetailsQuery;
    parameters: { owner: string; repo: string; number: number };
  }) {
    const { data } = await this.reads.get({
      scope: props.query.connectionId,
      route: 'GET /repos/{owner}/{repo}/pulls/{number}',
      parameters: props.parameters,
      token: props.query.token,
      schema: githubGuestPullRequestSchema,
      accept: fullBodyMediaType,
    });
    return data;
  }

  private async requestedReviewers(props: {
    query: GuestPullRequestDetailsQuery;
    parameters: { owner: string; repo: string; number: number };
  }) {
    const { data, headers } = await this.reads.get({
      scope: props.query.connectionId,
      route: 'GET /repos/{owner}/{repo}/pulls/{number}/requested_reviewers',
      parameters: { ...props.parameters, per_page: pageSize },
      token: props.query.token,
      schema: githubGuestRequestedReviewersSchema,
    });
    return {
      items: data,
      truncated: GithubGuestPullDetails.lastPageOf(headers['link']) > 1,
    };
  }

  private async page<Item>(props: {
    query: GuestPullRequestDetailsQuery;
    route: GithubGuestRoute;
    parameters: { owner: string; repo: string; number: number };
    schema: z.ZodType<Item[]>;
    number: number;
  }) {
    return this.reads.get({
      scope: props.query.connectionId,
      route: props.route,
      parameters: {
        ...props.parameters,
        per_page: pageSize,
        page: props.number,
      },
      token: props.query.token,
      schema: props.schema,
      accept: fullBodyMediaType,
    });
  }

  /**
   * Every page, first to last, for a list whose whole history decides the answer, such as
   * each reviewer's latest stand. Pages are read one at a time, so the first refusal
   * stops the rest.
   */
  private async everyPage<Item>(props: {
    query: GuestPullRequestDetailsQuery;
    route: GithubGuestRoute;
    parameters: { owner: string; repo: string; number: number };
    schema: z.ZodType<Item[]>;
  }): Promise<Newest<Item>> {
    const first = await this.page({ ...props, number: 1 });
    const lastPage = GithubGuestPullDetails.lastPageOf(first.headers['link']);

    const rest = await this.pagesFrom({ ...props, number: 2, lastPage });

    const items = [...first.data, ...rest];
    return {
      items,
      truncated: items.length > githubPullDetailsConversationLimit,
    };
  }

  /**
   * Pages `number` through `lastPage`, in order, each read only once the one before it
   * has answered.
   */
  private async pagesFrom<Item>(props: {
    query: GuestPullRequestDetailsQuery;
    route: GithubGuestRoute;
    parameters: { owner: string; repo: string; number: number };
    schema: z.ZodType<Item[]>;
    number: number;
    lastPage: number;
  }): Promise<Item[]> {
    if (props.number > props.lastPage) {
      return [];
    }

    const { data } = await this.page(props);
    const later = await this.pagesFrom({ ...props, number: props.number + 1 });

    return [...data, ...later];
  }

  private async newest<Item>(props: {
    query: GuestPullRequestDetailsQuery;
    route: GithubGuestRoute;
    parameters: { owner: string; repo: string; number: number };
    schema: z.ZodType<Item[]>;
  }): Promise<Newest<Item>> {
    const page = async (number: number) => this.page({ ...props, number });

    const first = await page(1);
    const lastPage = GithubGuestPullDetails.lastPageOf(first.headers['link']);
    if (lastPage < 2) {
      return {
        items: first.data,
        truncated: first.data.length > githubPullDetailsConversationLimit,
      };
    }

    const last = await page(lastPage);
    if (last.data.length >= githubPullDetailsConversationLimit) {
      return { items: last.data, truncated: true };
    }
    const before = lastPage === 2 ? first : await page(lastPage - 1);
    return { items: [...before.data, ...last.data], truncated: true };
  }

  private static lastPageOf(link: string | number | undefined): number {
    return githubLastPageSchema.safeParse(link).data ?? 1;
  }

  /**
   * Each reviewer's latest review that took a stand, as the owned read's
   * `latestOpinionatedReviews` gives them.
   */
  private static latestOpinionated(
    reviews: readonly PullRequestReview[],
  ): PullRequestReviewer[] {
    const latest = new Map<string, PullRequestReviewer>();
    for (const review of reviews) {
      if (review.state !== 'COMMENTED') {
        latest.set(review.author.login.toLowerCase(), {
          login: review.author.login,
          state: review.state,
          submittedAt: review.submittedAt,
        });
      }
    }
    return [...latest.values()];
  }

  /**
   * A 403 is the token lacking the permission, and a 404 a pull request the token cannot
   * see. Rate limiting, a rejected token and an unavailable GitHub arrive already
   * translated, and any other failure passes through.
   */
  private static async guarded<T>(
    query: GuestPullRequestDetailsQuery,
    read: () => Promise<T>,
  ): Promise<T> {
    try {
      return await read();
    } catch (error) {
      const status = githubErrorStatusSchema.safeParse(error).data?.status;

      if (status === 404) {
        throw new PullRequestNotFoundError(query);
      }

      if (
        status === 403 ||
        (error instanceof GithubGraphqlError &&
          error.types.includes('FORBIDDEN'))
      ) {
        throw new PullRequestForbiddenError({
          repository: query.repository,
          cause: error,
        });
      }

      throw error;
    }
  }
}
