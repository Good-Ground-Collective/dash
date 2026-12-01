import { z } from 'zod';

import type { GithubRequest } from '#src/contracts/github-request.ts';

/** A route that reads. Anything that changes GitHub does not fit this type. */
export type GithubGuestRoute = `GET ${string}`;

export interface GithubGuestResponse {
  data: unknown;
  headers: unknown;
}

/**
 * The only way guest code reaches GitHub with a person's token, and it can only read: a
 * route must be a `GET`, so Dash cannot change anything in an organization it was given a
 * token for.
 */
export interface GithubGuestTransport {
  get(props: {
    route: GithubGuestRoute;
    parameters?: Record<string, string | number> | undefined;
    headers: Record<string, string>;
  }): Promise<GithubGuestResponse>;
}

const octokitGithubGuestTransportPropsSchema = z.object({
  request: z.custom<GithubRequest>((value) => value instanceof Function),
});

/** Sends each read through `@octokit/request`, refusing at run time any route that is not a `GET`. */
export class OctokitGithubGuestTransport implements GithubGuestTransport {
  private readonly request: GithubRequest;

  constructor(props: z.input<typeof octokitGithubGuestTransportPropsSchema>) {
    this.request = octokitGithubGuestTransportPropsSchema.parse(props).request;
  }

  async get(props: {
    route: GithubGuestRoute;
    parameters?: Record<string, string | number> | undefined;
    headers: Record<string, string>;
  }): Promise<GithubGuestResponse> {
    z.string().startsWith('GET ').parse(props.route);
    z.object({ url: z.never(), baseUrl: z.never() })
      .partial()
      .parse(props.parameters ?? {});
    const { data, headers } = await this.request(props.route, {
      ...props.parameters,
      method: 'GET',
      headers: props.headers,
    });
    return { data, headers };
  }
}
