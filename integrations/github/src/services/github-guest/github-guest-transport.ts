import { z } from 'zod';

import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubGuestRouteRefusedError } from '#src/errors.ts';
import { GithubGuestCalls } from '#src/services/github-guest/github-guest-calls.ts';

/** A route that reads. Anything that changes GitHub does not fit this type. */
export type GithubGuestRoute = `GET ${string}`;

/** The one route a guest may write to: submitting a review. */
export const githubGuestReviewRoute =
  'POST /repos/{owner}/{repo}/pulls/{pull_number}/reviews' as const;

const githubGuestReviewPropsSchema = z
  .object({
    owner: z.string().min(1),
    repo: z.string().min(1),
    pullNumber: z.number().int().positive(),
    event: z.enum(['APPROVE', 'REQUEST_CHANGES', 'COMMENT']),
    body: z.string().optional(),
    commitId: z.string().min(1),
    token: z.string().min(1),
  })
  .strict()
  .transform(({ owner, repo, pullNumber, event, body, commitId, token }) => {
    const request = {
      owner,
      repo,
      pull_number: pullNumber,
      event,
      commit_id: commitId,
      method: 'POST',
      headers: GithubGuestCalls.authorization({ token }),
    } as const;
    return body ? { ...request, body } : request;
  });

export type GithubGuestReviewProps = z.input<
  typeof githubGuestReviewPropsSchema
>;

export interface GithubGuestResponse {
  data: unknown;
  headers: unknown;
}

/**
 * The only way guest code reaches GitHub with a person's token. Every read goes through
 * `get`, which takes only a `GET` route. The single write is `postReview`, which can send
 * only the review route and builds its own request, so a caller cannot widen it into any
 * other write. Dash changes nothing else in an organization it was given a token for.
 */
export interface GithubGuestTransport {
  get(props: {
    route: GithubGuestRoute;
    parameters?: Record<string, string | number> | undefined;
    headers: Record<string, string>;
  }): Promise<GithubGuestResponse>;

  /** Rejects with `GithubGuestRouteRefusedError`, sending nothing, when `props` carries anything beyond the fields named here. */
  postReview(props: GithubGuestReviewProps): Promise<GithubGuestResponse>;
}

const octokitGithubGuestTransportPropsSchema = z.object({
  request: z.custom<GithubRequest>((value) => value instanceof Function),
});

/** Sends each read through `@octokit/request`, refusing at run time any route that is not a `GET`, and the one review submission through `postReview`. */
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

  async postReview(
    props: GithubGuestReviewProps,
  ): Promise<GithubGuestResponse> {
    const parsed = githubGuestReviewPropsSchema.safeParse(props);
    if (!parsed.success) {
      throw new GithubGuestRouteRefusedError({ cause: parsed.error });
    }
    const { data, headers } = await this.request(
      githubGuestReviewRoute,
      parsed.data,
    );
    return { data, headers };
  }
}
