import {
  type InspectedProjectsToken,
  ProjectsTokenRejectedError,
  type ProjectsTokenInspector,
} from '@dash/integrations-core';
import { z } from 'zod';

import { githubErrorStatusSchema } from '#src/contracts/github-error-status/github-error-status.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';

const fineGrainedPrefix = 'github_pat_';
const readProjectScope = 'read:project';
const projectScopes: ReadonlySet<string> = new Set([
  readProjectScope,
  'project',
]);

const githubUserSchema = z.object({ login: z.string().min(1) });

const githubTokenScopesSchema = z.string().transform((header) =>
  header
    .split(',')
    .map((scope) => scope.trim())
    .filter((scope) => scope.length > 0),
);

/**
 * Asks GitHub who a token acts as and what a classic token may do, from `GET /user` and its
 * `X-OAuth-Scopes` header. A fine-grained token has no scopes header, and GitHub refuses it
 * Projects a personal account owns, so it is reported as `fine-grained`. Only `read:project`
 * or `project` lets a classic token read a personal account's Projects.
 */
export class GithubProjectsTokenInspector implements ProjectsTokenInspector {
  private readonly request: GithubRequest;

  constructor(props: { request: GithubRequest }) {
    this.request = props.request;
  }

  async inspect(props: { token: string }): Promise<InspectedProjectsToken> {
    const { data, headers } = await this.whoAmI(props.token);
    const scopesHeader = githubTokenScopesSchema.safeParse(
      headers['x-oauth-scopes'],
    );
    if (props.token.startsWith(fineGrainedPrefix) || !scopesHeader.success) {
      return {
        login: githubUserSchema.parse(data).login,
        kind: 'fine-grained',
        scopes: [],
        readScope: readProjectScope,
        readsProjects: false,
        broaderScopes: [],
      };
    }

    const scopes = scopesHeader.data;
    return {
      login: githubUserSchema.parse(data).login,
      kind: 'classic',
      scopes,
      readScope: readProjectScope,
      readsProjects: scopes.some((scope) => projectScopes.has(scope)),
      broaderScopes: scopes.filter((scope) => scope !== readProjectScope),
    };
  }

  private async whoAmI(token: string) {
    try {
      return await this.request('GET /user', {
        headers: { authorization: `token ${token}` },
      });
    } catch (error) {
      if (githubErrorStatusSchema.safeParse(error).data?.status === 401) {
        throw new ProjectsTokenRejectedError({
          provider: 'github',
          cause: error,
        });
      }
      throw error;
    }
  }
}
