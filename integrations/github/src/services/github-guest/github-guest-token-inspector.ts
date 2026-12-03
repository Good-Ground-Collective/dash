import {
  GuestOrganizationNotFoundError,
  GuestTokenForbiddenByOrganizationError,
  type GuestTokenInspector,
  GuestTokenScopesMissingError,
  GuestTokenSsoRequiredError,
  type InspectedGuestToken,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  githubErrorStatusSchema,
  githubForbiddenSchema,
} from '#src/contracts/github-error-status/github-error-status.ts';
import {
  githubGuestOrganizationSchema,
  githubGuestRepositoryListSchema,
  githubGuestUserSchema,
  githubTokenExpirationSchema,
} from '#src/contracts/github-guest/github-guest-response.ts';
import {
  githubSsoNoticeSchema,
  githubSsoRefusalSchema,
  githubTokenScopesSchema,
} from '#src/contracts/github-guest/github-guest-token-headers.ts';
import {
  type GithubResponseHeaders,
  githubResponseHeadersSchema,
} from '#src/contracts/github-guest/github-response-headers.ts';
import { GithubGuestCalls } from '#src/services/github-guest/github-guest-calls.ts';
import {
  type GithubGuestRoute,
  type GithubGuestTransport,
  OctokitGithubGuestTransport,
} from '#src/services/github-guest/github-guest-transport.ts';

const fineGrainedPrefix = 'github_pat_';
const requiredScopes = ['repo', 'read:org'] as const;
const scopesThatImplyReadOrg: ReadonlySet<string> = new Set([
  'read:org',
  'write:org',
  'admin:org',
]);

const githubGuestTokenInspectorPropsSchema = z.object({
  transport: z.custom<GithubGuestTransport>(
    (value) => value instanceof OctokitGithubGuestTransport,
  ),
});

/**
 * Asks GitHub who a guest token acts as, what a classic token may do, and whether it reaches
 * the organization.
 *
 * A classic token's scopes come from the `X-OAuth-Scopes` header of `GET /user`; it must carry
 * `repo` and `read:org`, and scopes beyond them are reported, not refused. A fine-grained token
 * has no scopes and cannot read check results, so it is reported as such and nothing more is
 * asked of it. Reach is told by listing the organization's private repositories, which GitHub
 * refuses with a single sign-on notice until the token is authorized for the organization.
 *
 * Every request is a read.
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
    const fineGrained = token.startsWith(fineGrainedPrefix);
    const extraScopes = fineGrained
      ? []
      : GithubGuestTokenInspector.extraScopesOf(user.headers);

    const organization = await this.organization(props);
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
      extraScopes,
      expiresAt,
    };
    if (fineGrained) {
      return { ...summary, readsPrivateRepositories: false };
    }

    const privateRepositories = await this.privateRepositories({
      token,
      organization: organization.login,
      organizationId: String(organization.id),
    });
    return {
      ...summary,
      readsPrivateRepositories: privateRepositories.length > 0,
    };
  }

  private async organization(props: { organization: string; token: string }) {
    try {
      const { data } = await this.read({
        token: props.token,
        route: 'GET /orgs/{org}',
        parameters: { org: props.organization },
        organization: props.organization,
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
    organizationId: string;
  }): Promise<string[]> {
    for (const type of ['private', 'internal']) {
      const { data } = await this.read({
        token: props.token,
        route: 'GET /orgs/{org}/repos',
        parameters: { org: props.organization, type, per_page: 100 },
        organization: props.organization,
        organizationId: props.organizationId,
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
    organization?: string;
    organizationId?: string;
    schema: S;
  }) {
    const { data, headers } = await this.getRefusingUnauthorizedSso(props);
    const parsedHeaders = githubResponseHeadersSchema.parse(headers);
    GithubGuestTokenInspector.refuseWithheld({
      headers: parsedHeaders,
      organization: props.organization,
      organizationId: props.organizationId,
    });
    return { data: props.schema.parse(data), headers: parsedHeaders };
  }

  private async getRefusingUnauthorizedSso(props: {
    token: string;
    route: GithubGuestRoute;
    parameters?: Record<string, string | number>;
    organization?: string;
  }) {
    try {
      return await GithubGuestCalls.call(async () =>
        this.transport.get({
          route: props.route,
          parameters: props.parameters,
          headers: GithubGuestCalls.authorization(props),
        }),
      );
    } catch (error) {
      const refusal = githubSsoRefusalSchema.safeParse(error);
      if (refusal.success && props.organization !== undefined) {
        throw new GuestTokenSsoRequiredError({
          provider: 'github',
          organization: props.organization,
          authorizeUrl: refusal.data.authorizeUrl,
          cause: error,
        });
      }
      const forbidden = githubForbiddenSchema.safeParse(error);
      if (forbidden.success && props.organization !== undefined) {
        throw new GuestTokenForbiddenByOrganizationError({
          provider: 'github',
          organization: props.organization,
          reason: forbidden.data.message,
          cause: error,
        });
      }
      throw error;
    }
  }

  /** GitHub may answer a list with 200 and leave out an organization the token is not authorized for, saying so in `x-github-sso`. Partial results naming only other organizations are not a refusal. */
  private static refuseWithheld(props: {
    headers: GithubResponseHeaders;
    organization: string | undefined;
    organizationId: string | undefined;
  }): void {
    const notice = githubSsoNoticeSchema.safeParse(
      props.headers['x-github-sso'],
    ).data;
    if (props.organization === undefined || notice === undefined) {
      return;
    }
    const names =
      notice.partialOrganizationIds === null ||
      props.organizationId === undefined ||
      notice.partialOrganizationIds.includes(props.organizationId);
    if (names) {
      throw new GuestTokenSsoRequiredError({
        provider: 'github',
        organization: props.organization,
        authorizeUrl: notice.authorizeUrl,
      });
    }
  }

  /** The scopes beyond `repo` and `read:org`, after refusing a token that lacks either. `admin:org` and `write:org` include `read:org`. */
  private static extraScopesOf(headers: GithubResponseHeaders): string[] {
    const scopes =
      githubTokenScopesSchema.safeParse(headers['x-oauth-scopes']).data ?? [];
    const missing = requiredScopes.filter((required) =>
      required === 'read:org'
        ? !scopes.some((scope) => scopesThatImplyReadOrg.has(scope))
        : !scopes.includes(required),
    );
    if (missing.length > 0) {
      throw new GuestTokenScopesMissingError({ provider: 'github', missing });
    }
    return scopes.filter(
      (scope) => !requiredScopes.some((required) => required === scope),
    );
  }
}
