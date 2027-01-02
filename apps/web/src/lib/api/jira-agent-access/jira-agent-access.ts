import { z } from 'zod';
import {
  type JiraAgentAccessList,
  jiraAgentAccessListSchema,
  type JiraServiceAccountState,
  jiraServiceAccountStateSchema,
} from '#lib/api/jira-agent-access/jira-agent-access-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

const sitePathSchema = z
  .string()
  .regex(/^[a-z\d][a-z\d.-]{0,252}$/iu)
  .transform(
    (site) => `api/jira/agent-access/${encodeURIComponent(site)}` as const,
  );

export const httpJiraAgentAccessPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(20_000)
    .describe(
      'Connecting and adding have Mission Control ask Atlassian first, so this allows more than a plain read.',
    ),
});

export type HttpJiraAgentAccessProps = z.input<
  typeof httpJiraAgentAccessPropsSchema
>;

/** The Jira logins of the active workspace's agents. Every call rejects with a `MissionControlError` carrying Mission Control's code when it refuses. */
export interface JiraAgentAccessClient {
  list(): Promise<JiraAgentAccessList>;
  /** Connects the Dash app, or checks it again when it is connected. */
  connectApp(props: { site: string }): Promise<JiraAgentAccessList>;
  disconnectApp(props: { site: string }): Promise<JiraAgentAccessList>;
  addServiceAccount(props: {
    site: string;
    clientId: string;
    clientSecret: string;
  }): Promise<JiraServiceAccountState>;
  checkServiceAccount(props: {
    site: string;
  }): Promise<JiraServiceAccountState>;
  removeServiceAccount(props: {
    site: string;
  }): Promise<JiraServiceAccountState>;
}

/** Calls Mission Control's `/api/jira/agent-access` with credentials. */
export class HttpJiraAgentAccess implements JiraAgentAccessClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpJiraAgentAccessProps) {
    const valid = httpJiraAgentAccessPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async list(): Promise<JiraAgentAccessList> {
    return this.call({
      method: 'GET',
      path: 'api/jira/agent-access',
      schema: jiraAgentAccessListSchema,
    });
  }

  async connectApp(props: { site: string }): Promise<JiraAgentAccessList> {
    return this.call({
      method: 'PUT',
      path: `${sitePathSchema.parse(props.site)}/app`,
      schema: jiraAgentAccessListSchema,
    });
  }

  async disconnectApp(props: { site: string }): Promise<JiraAgentAccessList> {
    return this.call({
      method: 'DELETE',
      path: `${sitePathSchema.parse(props.site)}/app`,
      schema: jiraAgentAccessListSchema,
    });
  }

  async addServiceAccount(props: {
    site: string;
    clientId: string;
    clientSecret: string;
  }): Promise<JiraServiceAccountState> {
    return this.call({
      method: 'PUT',
      path: `${sitePathSchema.parse(props.site)}/service-account`,
      body: { clientId: props.clientId, clientSecret: props.clientSecret },
      schema: jiraServiceAccountStateSchema,
    });
  }

  async checkServiceAccount(props: {
    site: string;
  }): Promise<JiraServiceAccountState> {
    return this.call({
      method: 'POST',
      path: `${sitePathSchema.parse(props.site)}/service-account/check`,
      schema: jiraServiceAccountStateSchema,
    });
  }

  async removeServiceAccount(props: {
    site: string;
  }): Promise<JiraServiceAccountState> {
    return this.call({
      method: 'DELETE',
      path: `${sitePathSchema.parse(props.site)}/service-account`,
      schema: jiraServiceAccountStateSchema,
    });
  }

  private async call<T>(props: {
    method: 'GET' | 'PUT' | 'POST' | 'DELETE';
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
  static inBrowser(props: { baseUrl: string }): HttpJiraAgentAccess {
    return new HttpJiraAgentAccess({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
