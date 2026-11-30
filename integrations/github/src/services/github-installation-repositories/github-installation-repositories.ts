import { createAppAuth } from '@octokit/auth-app';
import { z } from 'zod';

import { githubAppConfigSchema } from '#src/contracts/github-app-config.ts';
import {
  type GithubInstallationRepositoryPage,
  githubInstallationRepositoryPageSchema,
  githubInstallationRepositoryPageSize,
} from '#src/contracts/github-installation-repository-page/github-installation-repository-page.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';

/** One page, counted from 1, of the repositories an installation covers, as GitHub answered it. */
export type ReadRepositoryPage = (
  page: number,
) => Promise<GithubInstallationRepositoryPage>;

export interface GithubInstallationRepositories {
  /** Answers with a call that reads the installation's repository list under one installation token. */
  pagesFor(installationId: string): Promise<ReadRepositoryPage>;
}

const appGithubInstallationRepositoriesPropsSchema = githubAppConfigSchema
  .pick({ appId: true, privateKey: true })
  .extend({
    request: z.custom<GithubRequest>((value) => value instanceof Function),
  });

/** The repository list of an installation, read with the App's installation token, which `@octokit/auth-app` caches. */
export class AppGithubInstallationRepositories implements GithubInstallationRepositories {
  private readonly request: GithubRequest;
  private readonly auth: ReturnType<typeof createAppAuth>;

  constructor(
    props: z.input<typeof appGithubInstallationRepositoriesPropsSchema>,
  ) {
    const { appId, privateKey, request } =
      appGithubInstallationRepositoriesPropsSchema.parse(props);
    this.request = request;
    this.auth = createAppAuth({ appId, privateKey, request });
  }

  async pagesFor(installationId: string): Promise<ReadRepositoryPage> {
    const { token } = await this.auth({
      type: 'installation',
      installationId,
    });
    return async (page) => {
      const { data } = await this.request('GET /installation/repositories', {
        headers: { authorization: `token ${token}` },
        per_page: githubInstallationRepositoryPageSize,
        page,
      });
      return githubInstallationRepositoryPageSchema.parse(data);
    };
  }
}
