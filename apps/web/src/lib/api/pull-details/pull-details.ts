import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type PullDetails,
  pullDetailsSchema,
} from '#lib/api/pull-details/pull-details-contracts.ts';

export const httpPullDetailsPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(10_000)
    .describe(
      'Mission Control reads GitHub live, caching for a minute, so it can take longer than a stored read.',
    ),
});

export type HttpPullDetailsProps = z.input<typeof httpPullDetailsPropsSchema>;

/** A pull request's conversation, read live from GitHub through Mission Control. */
export interface PullDetailsReads {
  /** Rejects with a `MissionControlError` carrying Mission Control's status and code. */
  get(id: string): Promise<PullDetails>;
}

/** Calls Mission Control's `GET /integrations/github/pulls/:id` with credentials. */
export class HttpPullDetails implements PullDetailsReads {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpPullDetailsProps) {
    const valid = httpPullDetailsPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async get(id: string): Promise<PullDetails> {
    const valid = z.string().min(1).parse(id);
    const path = `integrations/github/pulls/${encodeURIComponent(valid)}`;
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({ path, response, schema: pullDetailsSchema });
  }
}
