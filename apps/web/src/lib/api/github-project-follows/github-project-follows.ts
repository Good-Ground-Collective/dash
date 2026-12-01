import { z } from 'zod';
import {
  type GithubProject,
  type GithubProjectChoices,
  githubProjectChoicesSchema,
  type GithubProjectFollowList,
  githubProjectFollowListSchema,
} from '#lib/api/github-project-follows/github-project-follow-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpGithubProjectFollowsPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(20_000)
    .describe('Listing Projects has Mission Control ask GitHub first.'),
});

export type HttpGithubProjectFollowsProps = z.input<
  typeof httpGithubProjectFollowsPropsSchema
>;

/** What a person follows on their GitHub connections. Every call rejects with a `MissionControlError` carrying Mission Control's code when it refuses. */
export interface GithubProjectFollowChanges {
  /** A page of the Projects the connection can read, followed or not. Rejects with `GITHUB_PROJECTS_UNREADABLE` (422) for a personal account without a Projects token. */
  available(props: {
    id: string;
    after?: string | undefined;
  }): Promise<GithubProjectChoices>;
  list(props: { id: string }): Promise<GithubProjectFollowList>;
  /** Answers everything followed on the connection. */
  follow(props: {
    id: string;
    project: GithubProject;
  }): Promise<GithubProjectFollowList>;
  /** Answers everything still followed on the connection. */
  unfollow(props: {
    id: string;
    projectId: string;
  }): Promise<GithubProjectFollowList>;
}

/** Calls Mission Control's `/api/connections/:id/github-projects` and `/github-project-follows` with credentials. */
export class HttpGithubProjectFollows implements GithubProjectFollowChanges {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpGithubProjectFollowsProps) {
    const valid = httpGithubProjectFollowsPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async available(props: {
    id: string;
    after?: string | undefined;
  }): Promise<GithubProjectChoices> {
    const query =
      props.after === undefined
        ? ''
        : `?${new URLSearchParams({ after: props.after }).toString()}`;
    return this.call({
      method: 'GET',
      path: `${HttpGithubProjectFollows.connection(props.id)}/github-projects${query}`,
      schema: githubProjectChoicesSchema,
    });
  }

  async list(props: { id: string }): Promise<GithubProjectFollowList> {
    return this.call({
      method: 'GET',
      path: `${HttpGithubProjectFollows.connection(props.id)}/github-project-follows`,
      schema: githubProjectFollowListSchema,
    });
  }

  async follow(props: {
    id: string;
    project: GithubProject;
  }): Promise<GithubProjectFollowList> {
    return this.call({
      method: 'POST',
      path: `${HttpGithubProjectFollows.connection(props.id)}/github-project-follows`,
      body: props.project,
      schema: githubProjectFollowListSchema,
    });
  }

  async unfollow(props: {
    id: string;
    projectId: string;
  }): Promise<GithubProjectFollowList> {
    return this.call({
      method: 'DELETE',
      path: `${HttpGithubProjectFollows.connection(props.id)}/github-project-follows/${encodeURIComponent(props.projectId)}`,
      schema: githubProjectFollowListSchema,
    });
  }

  private async call<T>(props: {
    method: 'GET' | 'POST' | 'DELETE';
    path: string;
    body?: GithubProject;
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
  static inBrowser(props: { baseUrl: string }): HttpGithubProjectFollows {
    return new HttpGithubProjectFollows({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }

  private static connection(id: string): string {
    return `api/connections/${z.uuid().parse(id)}`;
  }
}
