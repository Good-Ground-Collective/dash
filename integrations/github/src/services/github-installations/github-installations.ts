import {
  type Installation,
  InstallationNotFoundError,
  type Repository,
} from '@dash/integrations-core';
import { createAppAuth } from '@octokit/auth-app';
import { z } from 'zod';

import { githubAccountSchema } from '#src/contracts/github-account.ts';
import { githubErrorStatusSchema } from '#src/contracts/github-error-status/github-error-status.ts';
import {
  githubInstallationRepositoryPageSchema,
  githubInstallationRepositoryPageSize,
} from '#src/contracts/github-installation-repository-page/github-installation-repository-page.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';

const installationResponseSchema = z
  .object({
    id: z.number(),
    account: githubAccountSchema,
    repository_selection: z.enum(['all', 'selected']),
    html_url: z.url(),
    suspended_at: z.string().nullable(),
    permissions: z
      .object({
        contents: z.enum(['read', 'write', 'admin']).optional(),
        pull_requests: z.enum(['read', 'write', 'admin']).optional(),
        issues: z.enum(['read', 'write', 'admin']).optional(),
        organization_projects: z.enum(['read', 'write', 'admin']).optional(),
      })
      .default({}),
  })
  .transform((installation) => ({
    id: installation.id,
    account: installation.account,
    repositorySelection: installation.repository_selection,
    htmlUrl: installation.html_url,
    suspendedAt: installation.suspended_at,
    permissions: {
      contents: installation.permissions.contents,
      pullRequests: installation.permissions.pull_requests,
      issues: installation.permissions.issues,
      organizationProjects: installation.permissions.organization_projects,
    },
  }));

/**
 * Installations of the App, read as the App. `@octokit/auth-app` mints the App JWTs and the
 * installation tokens, and caches each installation token until shortly before it expires.
 */
export class GithubInstallations {
  private readonly slug: string;
  private readonly request: GithubRequest;
  private readonly auth: ReturnType<typeof createAppAuth>;

  constructor(props: {
    appId: string;
    slug: string;
    privateKey: string;
    request: GithubRequest;
  }) {
    this.slug = props.slug;
    this.request = props.request;
    this.auth = createAppAuth({
      appId: props.appId,
      privateKey: props.privateKey,
      request: props.request,
    });
  }

  appPageUrl(): string {
    return `https://github.com/apps/${this.slug}`;
  }

  installUrl(props: { state: string; targetAccountId?: string }): string {
    const base = `${this.appPageUrl()}/installations/new`;
    if (props.targetAccountId === undefined) {
      const url = new URL(base);
      url.searchParams.set('state', props.state);
      return url.toString();
    }
    const url = new URL(`${base}/permissions`);
    url.searchParams.set('target_id', props.targetAccountId);
    url.searchParams.set('state', props.state);
    return url.toString();
  }

  async get(props: { installationId: string }): Promise<Installation> {
    const installation = await this.readAsApp(props);

    return {
      provider: 'github',
      externalId: String(installation.id),
      url: installation.htmlUrl,
      account: installation.account,
      repositorySelection: installation.repositorySelection,
      repositories: await this.listRepositories(props),
      suspended: installation.suspendedAt !== null,
    };
  }

  async isSuspended(props: { installationId: string }): Promise<boolean> {
    return (await this.readAsApp(props)).suspendedAt !== null;
  }

  /** How many repositories the installation covers, from one page of one. */
  async countRepositories(props: { installationId: string }): Promise<number> {
    const { data } = await this.request('GET /installation/repositories', {
      headers: { authorization: `Bearer ${await this.tokenFor(props)}` },
      per_page: 1,
    });
    return githubInstallationRepositoryPageSchema.parse(data).totalCount;
  }

  /** Every repository the installation covers, read with an installation token. */
  async listRepositories(props: {
    installationId: string;
  }): Promise<Repository[]> {
    const token = await this.tokenFor(props);
    const repositories: Repository[] = [];
    for (let page = 1; ; page += 1) {
      const { data } = await this.request('GET /installation/repositories', {
        headers: { authorization: `Bearer ${token}` },
        per_page: githubInstallationRepositoryPageSize,
        page,
      });
      const parsed = githubInstallationRepositoryPageSchema.parse(data);
      repositories.push(
        ...parsed.repositories.map((repository): Repository => ({
          provider: 'github',
          externalId: String(repository.id),
          url: repository.htmlUrl,
          fullName: repository.fullName,
          defaultBranch: repository.defaultBranch,
          archived: repository.archived,
        })),
      );
      if (
        parsed.repositories.length < githubInstallationRepositoryPageSize ||
        repositories.length >= parsed.totalCount
      ) {
        return repositories;
      }
    }
  }

  /** The installation record as GitHub keeps it, read with an App JWT. */
  async readAsApp(props: { installationId: string }) {
    const app = await this.auth({ type: 'app' });
    try {
      const { data } = await this.request(
        'GET /app/installations/{installation_id}',
        {
          headers: { authorization: `Bearer ${app.token}` },
          installation_id: Number(props.installationId),
        },
      );
      return installationResponseSchema.parse(data);
    } catch (error) {
      if (githubErrorStatusSchema.safeParse(error).data?.status === 404) {
        throw new InstallationNotFoundError({
          provider: 'github',
          installationId: props.installationId,
          cause: error,
        });
      }
      throw error;
    }
  }

  private async tokenFor(props: { installationId: string }): Promise<string> {
    const { token } = await this.auth({
      type: 'installation',
      installationId: props.installationId,
    });
    return token;
  }
}
