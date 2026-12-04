import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { ReviewPicksRefusal } from '#lib/api/review-picks/review-picks-errors.ts';
import {
  type ReviewPicksBudgetReport,
  reviewPicksBudgetReportSchema,
  type ReviewPicksQueued,
  reviewPicksQueuedSchema,
  type ReviewPicksReport,
  reviewPicksReportSchema,
} from '#lib/api/review-picks/review-picks-contracts.ts';

export const httpReviewPicksPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe(
      'Picks are read from what Mission Control stored, and a re-evaluation only queues a run, so neither waits on the model.',
    ),
});

export type HttpReviewPicksProps = z.input<typeof httpReviewPicksPropsSchema>;

const pullIdSchema = z
  .string()
  .min(1)
  .max(100)
  .describe('Mission Control refuses pull ids longer than this.');
const refusalBodySchema = z.object({ resetsAt: z.coerce.date().optional() });
const retryAfterSchema = z.coerce.number().int().positive();

/** The lines picked for a pull request and the action on them. Failures are `MissionControlError`s. */
export interface ReviewPicksClient {
  /** Rejects with `SIGN_IN_REQUIRED` (401) or `PULL_REQUEST_NOT_FOUND` (404). */
  read(pullId: string): Promise<ReviewPicksReport>;
  /** Where the month's budget for picking stands, for Settings. Rejects with `SIGN_IN_REQUIRED` (401). */
  readBudget(): Promise<ReviewPicksBudgetReport>;
  /**
   * Queues a new run; the result arrives as the `review-picks.ready` live event. Rejects with a
   * `ReviewPicksRefusal` for `SIGN_IN_REQUIRED`, `PULL_REQUEST_NOT_FOUND`,
   * `REVIEW_PICKS_RATE_LIMITED` (429), `REVIEW_PICKS_NOT_CONFIGURED` (503) or
   * `REVIEW_PICKS_BUDGET_USED` (409).
   */
  reEvaluate(pullId: string): Promise<ReviewPicksQueued>;
}

/** Calls Mission Control's `GET /review-picks/:pullId`, `GET /review-picks/budget` and `POST /review-picks/:pullId/re-evaluate` with credentials. */
export class HttpReviewPicks implements ReviewPicksClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpReviewPicksProps) {
    const valid = httpReviewPicksPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async read(pullId: string): Promise<ReviewPicksReport> {
    const path = `review-picks/${encodeURIComponent(pullIdSchema.parse(pullId))}`;
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: reviewPicksReportSchema,
    });
  }

  async readBudget(): Promise<ReviewPicksBudgetReport> {
    const path = 'review-picks/budget';
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: reviewPicksBudgetReportSchema,
    });
  }

  async reEvaluate(pullId: string): Promise<ReviewPicksQueued> {
    const path = `review-picks/${encodeURIComponent(pullIdSchema.parse(pullId))}/re-evaluate`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (response.ok && response.status !== 202) {
      throw new MissionControlError({
        path,
        status: response.status,
        message: 'Mission Control did not queue the re-evaluation',
      });
    }
    const refused = response.ok ? null : response.clone();
    try {
      return await this.endpoint.read({
        path,
        response,
        schema: reviewPicksQueuedSchema,
      });
    } catch (failure) {
      if (!(failure instanceof MissionControlError) || refused === null) {
        throw failure;
      }
      throw await HttpReviewPicks.refusalOf({ failure, response: refused });
    }
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpReviewPicks {
    return new HttpReviewPicks({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }

  private static async refusalOf(props: {
    failure: MissionControlError;
    response: Response;
  }): Promise<ReviewPicksRefusal> {
    const retryAfter = retryAfterSchema.safeParse(
      props.response.headers.get('retry-after'),
    );
    const body = refusalBodySchema.safeParse(
      await props.response.json().catch(() => null),
    );
    return new ReviewPicksRefusal({
      cause: props.failure,
      retryAfterSeconds: retryAfter.success ? retryAfter.data : null,
      resetsAt: body.success ? (body.data.resetsAt ?? null) : null,
    });
  }
}
