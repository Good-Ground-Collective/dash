import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import {
  jsonTextSchema,
  MissionControlEndpoint,
} from '#lib/api/mission-control-endpoint.ts';
import { ObjectiveSyncCooldownError } from '#lib/api/objective-sync/objective-sync-cooldown-error.ts';
import {
  objectiveSyncCooldownSchema,
  type ObjectiveSyncStarted,
  objectiveSyncStartedSchema,
} from '#lib/api/objective-sync/objective-sync-contracts.ts';

export const httpObjectiveSyncPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe('Mission Control answers before the tracker read ends.'),
});

export type HttpObjectiveSyncProps = z.input<
  typeof httpObjectiveSyncPropsSchema
>;

/** Reading an objective's tracker on demand. Failures are `MissionControlError`s. */
export interface ObjectiveSync {
  /** Rejects with `ObjectiveSyncCooldownError` within the connection's cooldown. */
  syncNow(props: { id: string }): Promise<ObjectiveSyncStarted>;
}

/** Calls Mission Control's `POST /objectives/:id/sync` with credentials. */
export class HttpObjectiveSync implements ObjectiveSync {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpObjectiveSyncProps) {
    const valid = httpObjectiveSyncPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async syncNow(props: { id: string }): Promise<ObjectiveSyncStarted> {
    const path = `objectives/${encodeURIComponent(props.id)}/sync`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const retryAfterSeconds = await this.cooldownSeconds(response);
    if (retryAfterSeconds !== null) {
      throw new ObjectiveSyncCooldownError({ path, retryAfterSeconds });
    }
    return this.endpoint.read({
      path,
      response,
      schema: objectiveSyncStartedSchema,
    });
  }

  /** The wait a cooldown refusal names. Reads a copy, leaving the body to be read. */
  private async cooldownSeconds(response: Response): Promise<number | null> {
    if (response.status !== 429) return null;
    const cooldown = jsonTextSchema
      .pipe(objectiveSyncCooldownSchema)
      .safeParse(await response.clone().text());
    return cooldown.success ? cooldown.data.retryAfterSeconds : null;
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpObjectiveSync {
    return new HttpObjectiveSync({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
