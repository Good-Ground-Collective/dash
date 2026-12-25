import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type PullReviewResult,
  pullReviewResultSchema,
  type PullReviewStateData,
  pullReviewStateDataSchema,
  type PullReviewSubmission,
} from '#lib/api/pull-reviews/pull-review-contracts.ts';

export const httpPullReviewsPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe(
      'A review is one stored read or one GitHub call, so a slow answer is a failed one.',
    ),
});

export type HttpPullReviewsProps = z.input<typeof httpPullReviewsPropsSchema>;

/**
 * Reads whether the signed-in person may review a pull request, and posts their review as them.
 * Failures are `MissionControlError`s, code `SIGN_IN_REQUIRED` (401) when signed out.
 */
export interface PullReviewsClient {
  /** Rejects with code `PULL_REQUEST_NOT_FOUND` (404) for a pull request Dash does not hold. */
  state(props: { id: string }): Promise<PullReviewStateData>;
  /**
   * Rejects with `REVIEW_HEAD_MOVED` (409), `REVIEW_OWN_PULL_REQUEST`, `REVIEW_NOT_OPEN`,
   * `REVIEW_NOT_PERMITTED`, `REVIEW_GUEST_TOKEN_NOT_YOURS`, `REVIEW_TOKEN_LOGIN_MISMATCH`,
   * `GITHUB_LOGIN_NOT_LINKED`, `GITHUB_AUTHORIZE_AGAIN`, `REVIEW_THROTTLED` and
   * `PULL_REQUEST_RATE_LIMITED` (429, with `retry-after`), `REVIEW_REFUSED`,
   * `REVIEW_IN_PROGRESS`, `GUEST_TOKEN_REJECTED` or `PULL_REQUEST_FORBIDDEN`.
   */
  submit(
    props: { id: string } & PullReviewSubmission,
  ): Promise<PullReviewResult>;
}

/** Calls Mission Control's `/integrations/github/pulls/:id/review-state` and `/reviews` routes with credentials, straight from the browser. */
export class HttpPullReviews implements PullReviewsClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpPullReviewsProps) {
    const valid = httpPullReviewsPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async state(props: { id: string }): Promise<PullReviewStateData> {
    const path = `integrations/github/pulls/${encodeURIComponent(props.id)}/review-state`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'GET',
      credentials: 'include',
      headers: new Headers({ accept: 'application/json' }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    return this.endpoint.read({
      path,
      response,
      schema: pullReviewStateDataSchema,
    });
  }

  async submit(
    props: { id: string } & PullReviewSubmission,
  ): Promise<PullReviewResult> {
    const { id, ...body } = props;
    const path = `integrations/github/pulls/${encodeURIComponent(id)}/reviews`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: new Headers({
        accept: 'application/json',
        'content-type': 'application/json',
      }),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    return this.endpoint.read({
      path,
      response,
      schema: pullReviewResultSchema,
    });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpPullReviews {
    return new HttpPullReviews({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
