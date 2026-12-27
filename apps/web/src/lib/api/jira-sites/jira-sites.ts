import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type JiraSite,
  type JiraSiteList,
  type JiraSiteWebhook,
  jiraSiteListSchema,
  jiraSiteSchema,
  jiraSiteWebhookSchema,
} from '#lib/api/jira-sites/jira-site-contracts.ts';

export const httpJiraSitesPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(20_000)
    .describe(
      'Adding a site has Mission Control ask Atlassian about it first, so this allows more than a plain read.',
    ),
});

export type HttpJiraSitesProps = z.input<typeof httpJiraSitesPropsSchema>;

/** The person's Jira sites. Every call rejects with a `MissionControlError` carrying Mission Control's code when it refuses. */
export interface JiraSiteChanges {
  list(): Promise<JiraSiteList>;
  /** Mission Control checks the credentials with Atlassian before keeping them, and refuses with code `JIRA_SITE_REFUSED` and a message to show. */
  add(props: { site: string; email: string; token: string }): Promise<JiraSite>;
  /** Answers the sites left. */
  remove(props: { id: string }): Promise<JiraSiteList>;
}

/**
 * The webhook each of the person's Jira sites sends Dash. Every call rejects with a
 * `MissionControlError` carrying Mission Control's code when it refuses.
 */
export interface JiraSiteWebhookChanges {
  webhook(props: { siteId: string }): Promise<JiraSiteWebhook>;
  registerWebhook(props: { siteId: string }): Promise<JiraSiteWebhook>;
  rotateWebhook(props: { siteId: string }): Promise<JiraSiteWebhook>;
}

/** Calls Mission Control's `/api/jira/sites` with credentials. */
export class HttpJiraSites implements JiraSiteChanges, JiraSiteWebhookChanges {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpJiraSitesProps) {
    const valid = httpJiraSitesPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async list(): Promise<JiraSiteList> {
    return this.call({
      method: 'GET',
      path: 'api/jira/sites',
      schema: jiraSiteListSchema,
    });
  }

  async add(props: {
    site: string;
    email: string;
    token: string;
  }): Promise<JiraSite> {
    return this.call({
      method: 'POST',
      path: 'api/jira/sites',
      body: { site: props.site, email: props.email, token: props.token },
      schema: jiraSiteSchema,
    });
  }

  async remove(props: { id: string }): Promise<JiraSiteList> {
    return this.call({
      method: 'DELETE',
      path: `api/jira/sites/${z.uuid().parse(props.id)}`,
      schema: jiraSiteListSchema,
    });
  }

  async webhook(props: { siteId: string }): Promise<JiraSiteWebhook> {
    return this.call({
      method: 'GET',
      path: HttpJiraSites.webhookPath(props.siteId),
      schema: jiraSiteWebhookSchema,
    });
  }

  async registerWebhook(props: { siteId: string }): Promise<JiraSiteWebhook> {
    return this.call({
      method: 'POST',
      path: HttpJiraSites.webhookPath(props.siteId),
      schema: jiraSiteWebhookSchema,
    });
  }

  async rotateWebhook(props: { siteId: string }): Promise<JiraSiteWebhook> {
    return this.call({
      method: 'POST',
      path: `${HttpJiraSites.webhookPath(props.siteId)}/rotate`,
      schema: jiraSiteWebhookSchema,
    });
  }

  private async call<T>(props: {
    method: 'GET' | 'POST' | 'DELETE';
    path: string;
    body?: Record<string, string>;
    schema: z.ZodType<T>;
  }): Promise<T> {
    const headers = new Headers({ accept: 'application/json' });
    const init: RequestInit = {
      method: props.method,
      credentials: 'include',
      headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    };
    if (props.body !== undefined) {
      headers.set('content-type', 'application/json');
      init.body = JSON.stringify(props.body);
    }
    const response = await this.fetcher(this.endpoint.url(props.path), init);
    return this.endpoint.read({
      path: props.path,
      response,
      schema: props.schema,
    });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpJiraSites {
    return new HttpJiraSites({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }

  private static webhookPath(siteId: string): string {
    return `api/jira/sites/${z.uuid().parse(siteId)}/webhook`;
  }
}
