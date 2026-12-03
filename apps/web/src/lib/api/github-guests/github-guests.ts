import { z } from 'zod';
import {
  type GithubGuestAdded,
  type GithubGuestList,
  githubGuestAddedSchema,
  githubGuestListSchema,
} from '#lib/api/github-guests/github-guest-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpGithubGuestsPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(20_000)
    .describe(
      'Adding a token has Mission Control ask GitHub about it first, with several calls, so this allows more than a plain read.',
    ),
});

export type HttpGithubGuestsProps = z.input<typeof httpGithubGuestsPropsSchema>;

/** The person's GitHub guest connections. Every call rejects with a `MissionControlError` carrying Mission Control's code when it refuses. */
export interface GithubGuestChanges {
  list(): Promise<GithubGuestList>;
  /** Mission Control checks the token with GitHub before keeping it, and refuses with code `GITHUB_GUEST_REFUSED` and a message to show. */
  add(props: {
    organization: string;
    token: string;
  }): Promise<GithubGuestAdded>;
  /** Answers the guest connections left. */
  remove(props: { id: string }): Promise<GithubGuestList>;
}

/** Calls Mission Control's `/api/github/guests` with credentials. */
export class HttpGithubGuests implements GithubGuestChanges {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpGithubGuestsProps) {
    const valid = httpGithubGuestsPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async list(): Promise<GithubGuestList> {
    return this.call({
      method: 'GET',
      path: 'api/github/guests',
      schema: githubGuestListSchema,
    });
  }

  async add(props: {
    organization: string;
    token: string;
  }): Promise<GithubGuestAdded> {
    return this.call({
      method: 'POST',
      path: 'api/github/guests',
      body: { organization: props.organization, token: props.token },
      schema: githubGuestAddedSchema,
    });
  }

  async remove(props: { id: string }): Promise<GithubGuestList> {
    return this.call({
      method: 'DELETE',
      path: `api/github/guests/${z.uuid().parse(props.id)}`,
      schema: githubGuestListSchema,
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
  static inBrowser(props: { baseUrl: string }): HttpGithubGuests {
    return new HttpGithubGuests({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
