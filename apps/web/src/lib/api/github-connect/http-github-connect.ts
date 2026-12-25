import { z } from 'zod';
import {
  type GithubConnectStatus,
  githubConnectStatusSchema,
} from '#lib/api/github-connect/github-connect-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpGithubConnectPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z.number().int().positive().default(5000),
});

export type HttpGithubConnectProps = z.input<
  typeof httpGithubConnectPropsSchema
>;

/**
 * The person's linked GitHub account and the repositories Dash holds. Failures are
 * `MissionControlError`s.
 */
export interface GithubConnect {
  status(): Promise<GithubConnectStatus>;
}

/** Calls Mission Control's `GET /integrations/github/connect` with credentials. */
export class HttpGithubConnect implements GithubConnect {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpGithubConnectProps) {
    const valid = httpGithubConnectPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async status(): Promise<GithubConnectStatus> {
    const path = 'integrations/github/connect';
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: githubConnectStatusSchema,
    });
  }
}
