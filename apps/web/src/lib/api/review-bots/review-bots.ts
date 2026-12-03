import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type ReviewBotList,
  reviewBotListSchema,
} from '#lib/api/review-bots/review-bots-contracts.ts';

export const httpReviewBotsPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe(
      'Review bots are stored by Mission Control, so they never wait on GitHub.',
    ),
});

export type HttpReviewBotsProps = z.input<typeof httpReviewBotsPropsSchema>;

/**
 * The review bots each of the signed-in person's GitHub connections lists. Failures are
 * `MissionControlError`s: code `CONNECTION_NOT_FOUND` (404) for a connection that is not
 * theirs, and a 400 for a login GitHub could not have.
 */
export interface ReviewBotsClient {
  read(props: { connectionId: string }): Promise<ReviewBotList>;
  /** Replaces the whole list, an empty one included, and answers it as Mission Control saved it. */
  replace(props: {
    connectionId: string;
    logins: readonly string[];
  }): Promise<ReviewBotList>;
}

/** Calls Mission Control's `/integrations/github/connections/:connectionId/review-bots` routes with credentials, straight from the browser. */
export class HttpReviewBots implements ReviewBotsClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpReviewBotsProps) {
    const valid = httpReviewBotsPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async read(props: { connectionId: string }): Promise<ReviewBotList> {
    const path = HttpReviewBots.path(props.connectionId);
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({ path, response, schema: reviewBotListSchema });
  }

  async replace(props: {
    connectionId: string;
    logins: readonly string[];
  }): Promise<ReviewBotList> {
    const path = HttpReviewBots.path(props.connectionId);
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'PUT',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ logins: props.logins }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({ path, response, schema: reviewBotListSchema });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpReviewBots {
    return new HttpReviewBots({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }

  private static path(connectionId: string): string {
    return `integrations/github/connections/${encodeURIComponent(connectionId)}/review-bots`;
  }
}
