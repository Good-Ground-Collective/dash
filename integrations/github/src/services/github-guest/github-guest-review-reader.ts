import type {
  ActivityReview,
  GuestActivityQuery,
} from '@dash/integrations-core';
import { z } from 'zod';

import { githubErrorStatusSchema } from '#src/contracts/github-error-status/github-error-status.ts';
import { githubGuestReviewsSchema } from '#src/contracts/github-guest/github-guest-response.ts';
import { githubLastPageSchema } from '#src/contracts/github-guest/github-response-headers.ts';
import type {
  ConditionalResponse,
  GithubConditionalReads,
} from '#src/services/github-guest/github-conditional-reads.ts';

const reviewsRoute = 'GET /repos/{owner}/{repo}/pulls/{pull_number}/reviews';

const reviewsPageSize = 100;

const githubGuestReviewReaderPropsSchema = z.object({
  reads: z.custom<GithubConditionalReads>(),
});

type ReviewsRead = ConditionalResponse<ActivityReview[]>;

/** Reads who has reviewed a pull request, with a person's own token. */
export interface GuestReviewReader {
  /** Each reviewer's latest submitted review, empty when GitHub refuses the token the reviews. */
  latest(props: {
    query: GuestActivityQuery;
    owner: string;
    repo: string;
    pullNumber: number;
  }): Promise<ActivityReview[]>;
}

/**
 * Reads a pull request's reviews, which GitHub lists oldest first, 100 to a page, so the
 * newest are on the last page. That page is read too when the first names it in its `link`
 * header. A 304 replay may come without a `link` header, so a pull request with more than 100
 * reviews can then report its first page only. A refusal (403 or 404) reads as no reviews.
 */
export class GithubGuestReviewReader implements GuestReviewReader {
  private readonly reads: GithubConditionalReads;

  constructor(props: z.input<typeof githubGuestReviewReaderPropsSchema>) {
    this.reads = githubGuestReviewReaderPropsSchema.parse(props).reads;
  }

  async latest(props: {
    query: GuestActivityQuery;
    owner: string;
    repo: string;
    pullNumber: number;
  }): Promise<ActivityReview[]> {
    const first = await this.page({ ...props, page: 1 });
    const lastPage = githubLastPageSchema.safeParse(
      first?.headers['link'],
    ).data;
    const last =
      lastPage === undefined || lastPage < 2
        ? null
        : await this.page({ ...props, page: lastPage });

    const latest = new Map<string, ActivityReview>();
    for (const review of [...(first?.data ?? []), ...(last?.data ?? [])]) {
      latest.set(review.login.toLowerCase(), review);
    }
    return [...latest.values()];
  }

  private async page(props: {
    query: GuestActivityQuery;
    owner: string;
    repo: string;
    pullNumber: number;
    page: number;
  }): Promise<ReviewsRead | null> {
    const firstPage = {
      owner: props.owner,
      repo: props.repo,
      pull_number: props.pullNumber,
      per_page: reviewsPageSize,
    };
    const parameters =
      props.page > 1 ? { ...firstPage, page: props.page } : firstPage;

    try {
      return await this.reads.get({
        scope: props.query.connectionId,
        route: reviewsRoute,
        parameters,
        token: props.query.token,
        schema: githubGuestReviewsSchema,
      });
    } catch (error) {
      const status = githubErrorStatusSchema.safeParse(error).data?.status;
      if (status === 403 || status === 404) {
        return null;
      }
      throw error;
    }
  }
}
