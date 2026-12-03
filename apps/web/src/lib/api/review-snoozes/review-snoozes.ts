import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type ReviewSnoozeResult,
  reviewSnoozeResultSchema,
} from '#lib/api/review-snoozes/review-snoozes-contracts.ts';

export const httpReviewSnoozesPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe(
      'Snoozes are stored by Mission Control, so they never wait on GitHub.',
    ),
});

export type HttpReviewSnoozesProps = z.input<
  typeof httpReviewSnoozesPropsSchema
>;

/**
 * Hides and shows the signed-in person's review requests on every device. Failures are
 * `MissionControlError`s, code `SIGN_IN_REQUIRED` when signed out.
 */
export interface ReviewSnoozesClient {
  /** Hides the request until `until`, or until its head is no longer `headSha`. Rejects with code `SNOOZE_IN_PAST` (400) when `until` has passed. */
  snooze(props: {
    pullRequestId: string;
    headSha: string;
    until: Date;
  }): Promise<ReviewSnoozeResult>;
  /** Shows the request again. Succeeds when it was not snoozed. */
  unsnooze(props: { pullRequestId: string }): Promise<ReviewSnoozeResult>;
}

/** Calls Mission Control's `/integrations/github/review-requests/:pullRequestId/snooze` routes with credentials, straight from the browser. */
export class HttpReviewSnoozes implements ReviewSnoozesClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpReviewSnoozesProps) {
    const valid = httpReviewSnoozesPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async snooze(props: {
    pullRequestId: string;
    headSha: string;
    until: Date;
  }): Promise<ReviewSnoozeResult> {
    return this.send({
      method: 'PUT',
      pullRequestId: props.pullRequestId,
      body: { headSha: props.headSha, until: props.until.toISOString() },
    });
  }

  async unsnooze(props: {
    pullRequestId: string;
  }): Promise<ReviewSnoozeResult> {
    return this.send({ method: 'DELETE', pullRequestId: props.pullRequestId });
  }

  private async send(props: {
    method: 'PUT' | 'DELETE';
    pullRequestId: string;
    body?: object;
  }): Promise<ReviewSnoozeResult> {
    const path = `integrations/github/review-requests/${encodeURIComponent(props.pullRequestId)}/snooze`;
    const headers = new Headers({ accept: 'application/json' });
    if (props.body !== undefined) {
      headers.set('content-type', 'application/json');
    }

    const response = await this.fetcher(this.endpoint.url(path), {
      method: props.method,
      credentials: 'include',
      headers,
      body: props.body === undefined ? null : JSON.stringify(props.body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    return this.endpoint.read({
      path,
      response,
      schema: reviewSnoozeResultSchema,
    });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpReviewSnoozes {
    return new HttpReviewSnoozes({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
