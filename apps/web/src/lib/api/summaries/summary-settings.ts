import { z } from 'zod';
import {
  type SummarySettings,
  summarySettingsSchema,
} from '#lib/api/summaries/summary-settings-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpSummarySettingsPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe(
      'Settings are read from what Mission Control stored, so they never wait on the model.',
    ),
});

export type HttpSummarySettingsProps = z.input<
  typeof httpSummarySettingsPropsSchema
>;

/** The signed-in person's choice to have session summaries, and where the month's summary budget stands. Failures are `MissionControlError`s. */
export interface SummarySettingsClient {
  read(): Promise<SummarySettings>;
  /** Stores the choice and answers the settings as they now stand. */
  choose(props: { enabled: boolean }): Promise<SummarySettings>;
}

/** Calls Mission Control's `GET` and `PUT /summaries/settings` with credentials. */
export class HttpSummarySettings implements SummarySettingsClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpSummarySettingsProps) {
    const valid = httpSummarySettingsPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async read(): Promise<SummarySettings> {
    const path = 'summaries/settings';
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: summarySettingsSchema,
    });
  }

  async choose(props: { enabled: boolean }): Promise<SummarySettings> {
    const path = 'summaries/settings';
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'PUT',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ enabled: props.enabled }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: summarySettingsSchema,
    });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpSummarySettings {
    return new HttpSummarySettings({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
