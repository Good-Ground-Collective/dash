import { z } from 'zod';
import {
  type BenchOverrides,
  type BenchSettings,
  benchSettingsListSchema,
  benchSettingsSchema,
} from '#lib/api/benches/bench-settings-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpBenchSettingsPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe(
      'Settings are stored by Mission Control, so they never wait long.',
    ),
});

export type HttpBenchSettingsProps = z.input<
  typeof httpBenchSettingsPropsSchema
>;

/**
 * What each bench of the person's active workspace watches, and whether it is Personal. Failures are
 * `MissionControlError`s: code `SIGN_IN_REQUIRED` when signed out, `BENCH_NOT_FOUND` (404) for a
 * bench that isn't in the workspace, and from `setPersonal` `BENCH_PAIRER_ONLY` (403) for anyone but
 * the pairer and `BENCH_HAS_OTHERS_WORK` (409) while others have unfinished work on the bench.
 */
export interface BenchSettingsClient {
  list(): Promise<BenchSettings[]>;
  /** Replaces the bench's overrides and answers its settings afterwards. */
  change(props: {
    benchId: string;
    overrides: BenchOverrides;
  }): Promise<BenchSettings>;
  /** Marks the bench Personal or Shared and answers its settings afterwards. */
  setPersonal(props: {
    benchId: string;
    personal: boolean;
  }): Promise<BenchSettings>;
}

/** Calls Mission Control's `/api/benches/settings` routes with credentials, from the web server. */
export class HttpBenchSettings implements BenchSettingsClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpBenchSettingsProps) {
    const valid = httpBenchSettingsPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async list(): Promise<BenchSettings[]> {
    const path = 'api/benches/settings';
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'GET',
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const list = await this.endpoint.read({
      path,
      response,
      schema: benchSettingsListSchema,
    });
    return list.benches;
  }

  async change(props: {
    benchId: string;
    overrides: BenchOverrides;
  }): Promise<BenchSettings> {
    const path = `api/benches/${encodeURIComponent(props.benchId)}/settings`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'PUT',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(props.overrides),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({ path, response, schema: benchSettingsSchema });
  }

  async setPersonal(props: {
    benchId: string;
    personal: boolean;
  }): Promise<BenchSettings> {
    const path = `api/benches/${encodeURIComponent(props.benchId)}/personal`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'PUT',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ personal: props.personal }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({ path, response, schema: benchSettingsSchema });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpBenchSettings {
    return new HttpBenchSettings({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
