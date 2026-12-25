import { z } from 'zod';
import {
  type BenchCommandRecord,
  type BenchHarnessMatrix,
  benchCommandRecordSchema,
  benchHarnessMatrixSchema,
} from '#lib/api/benches/harness-updates-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpHarnessUpdatesPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe(
      'Mission Control answers from its own records, and asks the harnesses’ publishers only now and then, so it never waits long.',
    ),
});

export type HttpHarnessUpdatesProps = z.input<
  typeof httpHarnessUpdatesPropsSchema
>;

/**
 * The harnesses on a bench in the signed-in person's active workspace, and asking for them to be updated. Failures
 * are `MissionControlError`s: `SIGN_IN_REQUIRED` when signed out, `BENCH_NOT_FOUND` (404) for a
 * bench that workspace doesn't have, `BENCH_HARNESS_UPDATE_NOT_GRANTED` (403) for a bench paired
 * without the update permission, and `BENCH_HARNESS_NOT_UPDATABLE` (422) for a harness Dash
 * cannot update.
 */
export interface HarnessUpdatesClient {
  matrix(props: { benchId: string }): Promise<BenchHarnessMatrix>;
  /** Asks the bench to update one harness, naming it by id and nothing else, and answers the pending update. */
  request(props: {
    benchId: string;
    harnessId: string;
  }): Promise<BenchCommandRecord>;
}

/** Calls Mission Control's `/api/benches/:benchId/harness-updates` routes with credentials, from the web server. */
export class HttpHarnessUpdates implements HarnessUpdatesClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpHarnessUpdatesProps) {
    const valid = httpHarnessUpdatesPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async matrix(props: { benchId: string }): Promise<BenchHarnessMatrix> {
    const path = HttpHarnessUpdates.path(props.benchId);
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'GET',
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: benchHarnessMatrixSchema,
    });
  }

  async request(props: {
    benchId: string;
    harnessId: string;
  }): Promise<BenchCommandRecord> {
    const path = HttpHarnessUpdates.path(props.benchId);
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ harnessId: props.harnessId }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: benchCommandRecordSchema,
    });
  }

  private static path(benchId: string): string {
    return `api/benches/${encodeURIComponent(benchId)}/harness-updates`;
  }
}
