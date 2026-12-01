import {
  GuestOrganizationNotFoundError,
  type GuestTokenInspector,
  GuestTokenUnavailableError,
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
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { githubResponseHeadersSchema } from '#src/contracts/github-guest/github-response-headers.ts';
import { GithubGuestCalls } from '#src/services/github-guest/github-guest-calls.ts';

const fineGrainedPrefix = 'github_pat_';

/** The most private repositories whose answers the checks wait for before saying a permission can't be told. */
const maxProbedRepositories = 3;

const githubGuestTokenInspectorPropsSchema = z.object({
  request: z.custom<GithubRequest>((value) => value instanceof Function),
});

type Probe = 'issues' | 'pull requests' | 'contents';

/** How GitHub answered a write that fails validation: `writable` when the token may write, `readOnly` when it may not, `unknown` when the repository can't say. */
type ProbeAnswer = 'writable' | 'readOnly' | 'unknown';

/**
 * Asks GitHub who a fine-grained token acts as and what it may do in one organization.
 *
 * The resource owner is told by reach: a fine-grained token reaches the private repositories
 * of its own resource owner and of no other, while public ones are open to any token.
 *
 * Write access is told by probes that GitHub can never finish: `POST /repos/{owner}/{repo}/issues`,
 * `POST /repos/{owner}/{repo}/pulls` and `POST /repos/{owner}/{repo}/git/refs`, each with an
 * empty `body` and no `title`, `head`, `base`, `ref` or `sha`. GitHub checks the token's
 * permission first and validates the request second, so a token that may write is refused
 * with 422 (validation failed) before anything is created, and one that may not is refused
 * with 403. No request here can create an issue, a pull request or a ref, whatever the token
 * allows. Only Issues, Pull requests and Contents writes are probed; other permissions
 * (Actions, Administration, Workflows, Secrets) cannot be checked.
 */
export class GithubGuestTokenInspector implements GuestTokenInspector {
  private readonly request: GithubRequest;

  constructor(props: z.input<typeof githubGuestTokenInspectorPropsSchema>) {
    this.request = githubGuestTokenInspectorPropsSchema.parse(props).request;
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
      return { ...summary, ownedByOrganization: false, canWrite: false };
    }

    const privateRepositories = await this.privateRepositories({
      token,
      organization: organization.login,
    });
    return {
      ...summary,
      ownedByOrganization: privateRepositories.length > 0,
      canWrite: await this.canWrite({
        token,
        repositories: privateRepositories,
      }),
    };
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

  /** True when any probe says the token may write. Throws `GuestTokenUnavailableError` when a permission could not be told in the repositories tried, because a token whose permissions are unknown is not known to be read-only. */
  private async canWrite(props: {
    token: string;
    repositories: readonly string[];
  }): Promise<boolean> {
    const probes: Probe[] = ['issues', 'pull requests', 'contents'];
    for (const probe of probes) {
      let answer: ProbeAnswer = 'unknown';
      for (const fullName of props.repositories.slice(
        0,
        maxProbedRepositories,
      )) {
        answer = await this.probe({ token: props.token, fullName, probe });
        if (answer !== 'unknown') {
          break;
        }
      }
      if (answer === 'writable') {
        return true;
      }
      if (answer === 'unknown' && props.repositories.length > 0) {
        throw new GuestTokenUnavailableError({ provider: 'github' });
      }
    }
    return false;
  }

  private async probe(props: {
    token: string;
    fullName: string;
    probe: Probe;
  }): Promise<ProbeAnswer> {
    const [owner = '', repo = ''] = props.fullName.split('/');
    const routes = {
      issues: 'POST /repos/{owner}/{repo}/issues',
      'pull requests': 'POST /repos/{owner}/{repo}/pulls',
      contents: 'POST /repos/{owner}/{repo}/git/refs',
    } satisfies Record<Probe, string>;
    const route = routes[props.probe];
    try {
      await GithubGuestCalls.call(async () =>
        this.request(route, {
          owner,
          repo,
          body: '',
          headers: GithubGuestCalls.authorization(props),
        }),
      );
      return 'writable';
    } catch (error) {
      const status = githubErrorStatusSchema.safeParse(error).data?.status;
      if (status === 422) {
        return 'writable';
      }
      if (status === 403) {
        return 'readOnly';
      }
      if (status === 404 || status === 410) {
        return 'unknown';
      }
      throw error;
    }
  }

  private async read<S extends z.ZodType>(props: {
    token: string;
    route: string;
    parameters?: Record<string, string | number>;
    schema: S;
  }) {
    const { data, headers } = await GithubGuestCalls.call(async () =>
      this.request(props.route, {
        ...props.parameters,
        headers: GithubGuestCalls.authorization(props),
      }),
    );
    return {
      data: props.schema.parse(data),
      headers: githubResponseHeadersSchema.parse(headers),
    };
  }
}
