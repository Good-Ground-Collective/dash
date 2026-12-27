import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

/** `GET /api/github/webhook`: the GitHub App's page and its last delivery. */
export const githubWebhookSchema = z.object({
  appUrl: z.url({ protocol: /^https?$/u }),
  lastDeliveryAt: z.iso.datetime({ offset: true }).nullable(),
  lastEvent: z.string().nullable(),
});

export type GithubWebhook = z.infer<typeof githubWebhookSchema>;

export const httpGithubWebhookPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z.number().int().positive().default(10_000),
});

export type HttpGithubWebhookProps = z.input<
  typeof httpGithubWebhookPropsSchema
>;

export interface GithubWebhookReads {
  /** Rejects with a `MissionControlError` when Mission Control refuses. */
  get(): Promise<GithubWebhook>;
}

/** Calls Mission Control's `/api/github/webhook` with credentials. */
export class HttpGithubWebhook implements GithubWebhookReads {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpGithubWebhookProps) {
    const valid = httpGithubWebhookPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async get(): Promise<GithubWebhook> {
    const path = 'api/github/webhook';
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({ path, response, schema: githubWebhookSchema });
  }
}
