import { generateKeyPairSync } from 'node:crypto';
import { inspect } from 'node:util';

import { request } from '@octokit/request';
import { expect } from 'vitest';
import { z } from 'zod';

import { githubAppRequiredPermissions } from '#src/definitions/github-app-permissions/github-app-required-permissions.ts';
import { GithubAppTokenMinter } from '#src/services/github-app-token-minter/github-app-token-minter.ts';

const privateKey = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
}).privateKey;

export const grantedPermissions = Object.fromEntries(
  githubAppRequiredPermissions.map((required) => [
    required.permission,
    required.access,
  ]),
);

export const agentApp = { id: 1234, slug: 'acme-agent' };

export const agentInstallation = {
  app_id: 1234,
  suspended_at: null,
  permissions: grantedPermissions,
};

export const appRoute = 'GET /app';
export const installationRoute = 'GET /app/installations/42';
export const tokenRoute = 'POST /app/installations/42/access_tokens';

const fakeGithubAppPropsSchema = z.object({
  replies: z
    .record(
      z.string(),
      z.object({
        status: z.number().default(200),
        body: z.record(z.string(), z.unknown()),
      }),
    )
    .default({}),
});

/** GitHub as one agent's App sees it, behind `@octokit/request`'s `fetch`. Unrouted calls answer 404. */
export class FakeGithubApp {
  readonly calls: { route: string; authorization: string }[] = [];
  private readonly routes: z.output<typeof fakeGithubAppPropsSchema>['replies'];

  constructor(props: z.input<typeof fakeGithubAppPropsSchema> = {}) {
    const { replies } = fakeGithubAppPropsSchema.parse(props);
    this.routes = {
      [appRoute]: { status: 200, body: agentApp },
      [installationRoute]: { status: 200, body: agentInstallation },
      [tokenRoute]: {
        status: 201,
        body: {
          token: 'ghs_minted',
          expires_at: '2030-01-01T01:00:00Z',
          permissions: { metadata: 'read' },
        },
      },
      ...replies,
    };
  }

  minter(): GithubAppTokenMinter {
    return new GithubAppTokenMinter({
      appId: String(agentApp.id),
      slug: agentApp.slug,
      privateKey,
      request: request.defaults({
        request: {
          fetch: async (url: string, init: RequestInit) =>
            this.answer({ url, init }),
        },
      }),
    });
  }

  /** The claims of the JWT the first call was made with. */
  firstJwtClaims(): string {
    const [, payload = ''] = this.firstJwt().split('.');
    return Buffer.from(payload, 'base64url').toString('utf8');
  }

  firstJwt(): string {
    const [, jwt = ''] = this.calls[0]?.authorization.split(' ') ?? [];
    return jwt;
  }

  private answer(props: { url: string; init: RequestInit }): Response {
    const route = `${props.init.method} ${new URL(props.url).pathname}`;
    const authorization = new Headers(props.init.headers).get('authorization');
    this.calls.push({ route, authorization: authorization ?? '' });

    const { status, body } = this.routes[route] ?? {
      status: 404,
      body: { message: 'Not Found' },
    };
    return Response.json(body, { status });
  }

  /** Everything a rejection would print, causes and request details included. */
  static async rejectionOf(promise: Promise<object>): Promise<string> {
    const error = await promise.then(
      () => expect.unreachable('Expected a rejection'),
      (thrown: Error) => thrown,
    );
    return inspect(error, { depth: Number.POSITIVE_INFINITY });
  }
}
