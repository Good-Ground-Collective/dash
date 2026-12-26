import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type ObjectiveAttentionReport,
  objectiveAttentionSchema,
} from '#lib/api/objective-attention/objective-attention-contracts.ts';

export const httpObjectiveAttentionPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe(
      'How long, in milliseconds, the attention request waits before timing out. ' +
        'The list is worked out from stored tickets, so it never waits on the tracker.',
    ),
});

export type HttpObjectiveAttentionProps = z.input<
  typeof httpObjectiveAttentionPropsSchema
>;

/** What is stuck in an objective. Failures are `MissionControlError`s. */
export interface ObjectiveAttentionClient {
  /** Rejects with code `OBJECTIVE_NOT_FOUND` (404) for an id outside the person's connections. */
  attention(props: { id: string }): Promise<ObjectiveAttentionReport>;
}

/** Calls Mission Control's `GET /objectives/:id/attention` with credentials. */
export class HttpObjectiveAttention implements ObjectiveAttentionClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpObjectiveAttentionProps) {
    const valid = httpObjectiveAttentionPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async attention(props: { id: string }): Promise<ObjectiveAttentionReport> {
    const path = `objectives/${encodeURIComponent(props.id)}/attention`;
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: objectiveAttentionSchema,
    });
  }
}
