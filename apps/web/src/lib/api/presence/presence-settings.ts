import { z } from 'zod';
import {
  type Presence,
  presenceSchema,
} from '#lib/api/presence/presence-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

const presencePath = 'api/people/me/presence';

export const httpPresenceSettingsPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe('Presence is a stored flag, so it never waits on anything slow.'),
});

export type HttpPresenceSettingsProps = z.input<
  typeof httpPresenceSettingsPropsSchema
>;

/** The signed-in person's I’m away choice. Failures are `MissionControlError`s. */
export interface PresenceSettingsClient {
  read(): Promise<Presence>;
  /** Stores the choice and answers the presence as it now stands. */
  set(props: { away: boolean }): Promise<Presence>;
}

/** Calls Mission Control's `GET` and `PUT /api/people/me/presence` with credentials. */
export class HttpPresenceSettings implements PresenceSettingsClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpPresenceSettingsProps) {
    const valid = httpPresenceSettingsPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async read(): Promise<Presence> {
    const response = await this.fetcher(this.endpoint.url(presencePath), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path: presencePath,
      response,
      schema: presenceSchema,
    });
  }

  async set(props: { away: boolean }): Promise<Presence> {
    const response = await this.fetcher(this.endpoint.url(presencePath), {
      method: 'PUT',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ away: props.away }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path: presencePath,
      response,
      schema: presenceSchema,
    });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpPresenceSettings {
    return new HttpPresenceSettings({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
