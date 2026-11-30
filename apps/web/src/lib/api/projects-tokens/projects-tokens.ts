import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type ProjectsTokenSaved,
  projectsTokenSavedSchema,
  type ProjectsTokenStatus,
  projectsTokenStatusSchema,
} from '#lib/api/projects-tokens/projects-token-contracts.ts';

export const httpProjectsTokensPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(20_000)
    .describe(
      'Saving a token has Mission Control ask GitHub about it first, so this allows more than a plain read.',
    ),
});

export type HttpProjectsTokensProps = z.input<
  typeof httpProjectsTokensPropsSchema
>;

/** A personal-account connection's Projects token, for its owner. Every call rejects with a `MissionControlError` carrying Mission Control's code when it refuses. */
export interface ProjectsTokenChanges {
  read(props: { connectionId: string }): Promise<ProjectsTokenStatus>;
  /** Mission Control checks the token with GitHub before keeping it, and refuses with code `PROJECTS_TOKEN_REFUSED` and a message to show. */
  save(props: {
    connectionId: string;
    token: string;
  }): Promise<ProjectsTokenSaved>;
  remove(props: { connectionId: string }): Promise<ProjectsTokenStatus>;
}

/** Calls Mission Control's `/api/connections/:id/projects-token` with credentials. */
export class HttpProjectsTokens implements ProjectsTokenChanges {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpProjectsTokensProps) {
    const valid = httpProjectsTokensPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async read(props: { connectionId: string }): Promise<ProjectsTokenStatus> {
    return this.call({
      method: 'GET',
      connectionId: props.connectionId,
      schema: projectsTokenStatusSchema,
    });
  }

  async save(props: {
    connectionId: string;
    token: string;
  }): Promise<ProjectsTokenSaved> {
    return this.call({
      method: 'PUT',
      connectionId: props.connectionId,
      body: { token: props.token },
      schema: projectsTokenSavedSchema,
    });
  }

  async remove(props: { connectionId: string }): Promise<ProjectsTokenStatus> {
    return this.call({
      method: 'DELETE',
      connectionId: props.connectionId,
      schema: projectsTokenStatusSchema,
    });
  }

  private async call<T>(props: {
    method: 'GET' | 'PUT' | 'DELETE';
    connectionId: string;
    body?: object;
    schema: z.ZodType<T>;
  }): Promise<T> {
    const path = `api/connections/${z.uuid().parse(props.connectionId)}/projects-token`;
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
    const response = await this.fetcher(this.endpoint.url(path), init);
    return this.endpoint.read({ path, response, schema: props.schema });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpProjectsTokens {
    return new HttpProjectsTokens({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
