import {
  GuestOrganizationNotFoundError,
  type GuestTokenInspector,
  type InspectedGuestToken,
} from '@dash/integrations-core';
import { z } from 'zod';

import { githubErrorStatusSchema } from '#src/contracts/github-error-status/github-error-status.ts';
import {
  githubGuestOrganizationSchema,
  githubGuestRepositoryListSchema,
  githubGuestUserSchema,
  githubTokenExpirationSchema,
} from '#src/contracts/github-guest/github-guest-response.ts';
import { githubResponseHeadersSchema } from '#src/contracts/github-guest/github-response-headers.ts';
import { GithubGuestCalls } from '#src/services/github-guest/github-guest-calls.ts';
import {
  type GithubGuestRoute,
  type GithubGuestTransport,
  OctokitGithubGuestTransport,
} from '#src/services/github-guest/github-guest-transport.ts';

const fineGrainedPrefix = 'github_pat_';

const githubGuestTokenInspectorPropsSchema = z.object({
  transport: z.custom<GithubGuestTransport>(
    (value) => value instanceof OctokitGithubGuestTransport,
  ),
});

/**
 * Asks GitHub who a fine-grained token acts as and whether it reaches the organization.
 *
 * The resource owner is told by reach: a fine-grained token reaches the private repositories
 * of its own resource owner and of no other, while public ones are open to any token.
 *
 * Every request is a read. GitHub offers no way to list a token's permissions, so what the
 * token may change is not checked: Dash only ever reads, whatever the token allows.
 */
export class GithubGuestTokenInspector implements GuestTokenInspector {
  private readonly transport: GithubGuestTransport;

  constructor(props: z.input<typeof githubGuestTokenInspectorPropsSchema>) {
    this.transport =
      githubGuestTokenInspectorPropsSchema.parse(props).transport;
  }

  async inspect(props: {
    organization: string;
    token: string;
  }): Promise<InspectedGuestToken> {
    const { token } = props;
    const user = await this.read({
      token,
      route: 'GET /user',
      schema: githubGuestUserSchema,
    });
    const organization = await this.organization(props);
    const fineGrained = token.startsWith(fineGrainedPrefix);
    const expiresAt =
      githubTokenExpirationSchema.safeParse(
        user.headers['github-authentication-token-expiration'],
      ).data ?? null;
    const summary = {
      viewerLogin: user.data.login,
      organization: {
        externalId: String(organization.id),
        login: organization.login,
        url: organization.url,
      },
      fineGrained,
      expiresAt,
    };
    if (!fineGrained) {
      return { ...summary, ownedByOrganization: false };
    }

    const privateRepositories = await this.privateRepositories({
      token,
      organization: organization.login,
    });
    return { ...summary, ownedByOrganization: privateRepositories.length > 0 };
  }

  private async organization(props: { organization: string; token: string }) {
    try {
      const { data } = await this.read({
        token: props.token,
        route: 'GET /orgs/{org}',
        parameters: { org: props.organization },
        schema: githubGuestOrganizationSchema,
      });
      return data;
    } catch (error) {
      if (githubErrorStatusSchema.safeParse(error).data?.status === 404) {
        throw new GuestOrganizationNotFoundError({
          provider: 'github',
          organization: props.organization,
          cause: error,
        });
      }
      throw error;
    }
  }

  /** Asks for private repositories, then internal ones, so an organization with more than a page of public repositories still shows the one that proves ownership. */
  private async privateRepositories(props: {
    token: string;
    organization: string;
  }): Promise<string[]> {
    for (const type of ['private', 'internal']) {
      const { data } = await this.read({
        token: props.token,
        route: 'GET /orgs/{org}/repos',
        parameters: { org: props.organization, type, per_page: 100 },
        schema: githubGuestRepositoryListSchema,
      });
      const found = data
        .filter((repository) => !repository.public)
        .map(({ fullName }) => fullName);
      if (found.length > 0) {
        return found;
      }
    }
    return [];
  }

  private async read<S extends z.ZodType>(props: {
    token: string;
    route: GithubGuestRoute;
    parameters?: Record<string, string | number>;
    schema: S;
  }) {
    const { data, headers } = await GithubGuestCalls.call(async () =>
      this.transport.get({
        route: props.route,
        parameters: props.parameters,
        headers: GithubGuestCalls.authorization(props),
      }),
    );
    return {
      data: props.schema.parse(data),
      headers: githubResponseHeadersSchema.parse(headers),
    };
  }
}
