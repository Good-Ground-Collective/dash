import { z } from 'zod';
import {
  type NeedsYouDiagnostics,
  needsYouDiagnosticsSchema,
} from '#lib/api/needs-you-diagnostics/needs-you-diagnostics-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpNeedsYouDiagnosticsPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(5000)
    .describe('Everything here is read from what Mission Control stored.'),
});

export type HttpNeedsYouDiagnosticsProps = z.input<
  typeof httpNeedsYouDiagnosticsPropsSchema
>;

/** What Needs you considered for the signed-in person over the last 7 days. Failures are `MissionControlError`s. */
export interface NeedsYouDiagnosticsClient {
  /** Every candidate considered, raised or not and why, with the kinds Needs you no longer raises counted. */
  read(): Promise<NeedsYouDiagnostics>;
}

/** Calls Mission Control's `GET /needs-you/diagnostics` with credentials. */
export class HttpNeedsYouDiagnostics implements NeedsYouDiagnosticsClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpNeedsYouDiagnosticsProps) {
    const valid = httpNeedsYouDiagnosticsPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async read(): Promise<NeedsYouDiagnostics> {
    const path = 'needs-you/diagnostics';
    return this.endpoint.read({
      path,
      response: await this.fetcher(this.endpoint.url(path), {
        method: 'GET',
        credentials: 'include',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      }),
      schema: needsYouDiagnosticsSchema,
    });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpNeedsYouDiagnostics {
    return new HttpNeedsYouDiagnostics({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
