import { z } from 'zod';
import {
  type BenchTooling,
  benchToolingSchema,
} from '#lib/api/benches/bench-tooling-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpBenchToolingPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe(
      'Mission Control answers from its own records and a cache of what the publishers released, so it never waits long.',
    ),
});

export type HttpBenchToolingProps = z.input<typeof httpBenchToolingPropsSchema>;

/** The daemon and plugin versions of a bench in the signed-in person's active workspace. Failures are `MissionControlError`s: `SIGN_IN_REQUIRED` when signed out and `BENCH_NOT_FOUND` (404) for a bench that workspace doesn't have. */
export interface BenchToolingClient {
  read(props: { benchId: string }): Promise<BenchTooling>;
}

/** Calls Mission Control's `/api/benches/:benchId/tooling` route with credentials, from the web server. */
export class HttpBenchTooling implements BenchToolingClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpBenchToolingProps) {
    const valid = httpBenchToolingPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async read(props: { benchId: string }): Promise<BenchTooling> {
    const path = `api/benches/${encodeURIComponent(props.benchId)}/tooling`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'GET',
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: benchToolingSchema,
    });
  }
}
