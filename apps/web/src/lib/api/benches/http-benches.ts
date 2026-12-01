import { z } from 'zod';
import {
  type BenchMetricSeries,
  type BenchState,
  benchMetricSeriesSchema,
  benchStatesSchema,
} from '#lib/api/benches/bench-state-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpBenchesPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z.number().int().positive().default(5000),
});

export type HttpBenchesProps = z.input<typeof httpBenchesPropsSchema>;

/** What the signed-in person's benches last reported and how they measured. Failures are `MissionControlError`s. */
export interface BenchReads {
  list(): Promise<BenchState[]>;
  /** One bench's measurements over a range: samples for the part of it in the last 48 hours, rollups before that. */
  metrics(props: {
    benchId: string;
    from: Date;
    to: Date;
  }): Promise<BenchMetricSeries>;
}

/** Calls Mission Control's `GET /api/benches` and `GET /api/benches/:benchId/metrics` with credentials. */
export class HttpBenches implements BenchReads {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpBenchesProps) {
    const valid = httpBenchesPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async list(): Promise<BenchState[]> {
    const path = 'api/benches';
    const response = await this.get(this.endpoint.url(path));
    const states = await this.endpoint.read({
      path,
      response,
      schema: benchStatesSchema,
    });
    return states.benches;
  }

  async metrics(props: {
    benchId: string;
    from: Date;
    to: Date;
  }): Promise<BenchMetricSeries> {
    const path = `api/benches/${encodeURIComponent(props.benchId)}/metrics`;
    const url = this.endpoint.url(path);
    url.searchParams.set('from', props.from.toISOString());
    url.searchParams.set('to', props.to.toISOString());

    const response = await this.get(url);
    return this.endpoint.read({
      path,
      response,
      schema: benchMetricSeriesSchema,
    });
  }

  private get(url: URL): Promise<Response> {
    return this.fetcher(url, {
      method: 'GET',
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpBenches {
    return new HttpBenches({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
