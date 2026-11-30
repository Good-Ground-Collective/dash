import { z } from 'zod';
import {
  type JiraFollowList,
  type JiraFollowMatches,
  jiraFollowListSchema,
  jiraFollowMatchesSchema,
  type JiraWork,
} from '#lib/api/jira-follows/jira-follow-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpJiraFollowsPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(20_000)
    .describe('Searching has Mission Control ask Atlassian first.'),
});

export type HttpJiraFollowsProps = z.input<typeof httpJiraFollowsPropsSchema>;

/** What a person follows on their Jira sites. Every call rejects with a `MissionControlError` carrying Mission Control's code when it refuses. */
export interface JiraFollowChanges {
  list(props: { id: string }): Promise<JiraFollowList>;
  /** At most 50 ideas and epics of the site, followed or not. */
  search(props: { id: string; text: string }): Promise<JiraFollowMatches>;
  /** Answers everything followed on the site. */
  follow(props: { id: string; work: JiraWork }): Promise<JiraFollowList>;
  /** Answers everything still followed on the site. */
  unfollow(props: { id: string; key: string }): Promise<JiraFollowList>;
}

/** Calls Mission Control's `/api/jira/sites/:id/follows` with credentials. */
export class HttpJiraFollows implements JiraFollowChanges {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpJiraFollowsProps) {
    const valid = httpJiraFollowsPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async list(props: { id: string }): Promise<JiraFollowList> {
    return this.call({
      method: 'GET',
      path: `${HttpJiraFollows.site(props.id)}/follows`,
      schema: jiraFollowListSchema,
    });
  }

  async search(props: {
    id: string;
    text: string;
  }): Promise<JiraFollowMatches> {
    const query = new URLSearchParams({ q: props.text });
    return this.call({
      method: 'GET',
      path: `${HttpJiraFollows.site(props.id)}/follow-search?${query.toString()}`,
      schema: jiraFollowMatchesSchema,
    });
  }

  async follow(props: { id: string; work: JiraWork }): Promise<JiraFollowList> {
    return this.call({
      method: 'POST',
      path: `${HttpJiraFollows.site(props.id)}/follows`,
      body: props.work,
      schema: jiraFollowListSchema,
    });
  }

  async unfollow(props: { id: string; key: string }): Promise<JiraFollowList> {
    return this.call({
      method: 'DELETE',
      path: `${HttpJiraFollows.site(props.id)}/follows/${encodeURIComponent(props.key)}`,
      schema: jiraFollowListSchema,
    });
  }

  private async call<T>(props: {
    method: 'GET' | 'POST' | 'DELETE';
    path: string;
    body?: JiraWork;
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
  static inBrowser(props: { baseUrl: string }): HttpJiraFollows {
    return new HttpJiraFollows({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }

  private static site(id: string): string {
    return `api/jira/sites/${z.uuid().parse(id)}`;
  }
}
