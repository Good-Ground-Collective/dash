import {
  type FollowableProjectPage,
  type FollowableProjects,
  TrackerAccountUnsupportedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import { githubAppConfigSchema } from '#src/contracts/github-app-config.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { githubTrackerQueries } from '#src/contracts/github-tracker-queries.ts';
import { githubProjectChoicesDataSchema } from '#src/contracts/github-tracker-response.ts';
import {
  AppGithubGraphql,
  type GithubGraphql,
  type GraphqlCall,
} from '#src/services/github-graphql/github-graphql.ts';
import {
  PersonalProjectsTokenGraphql,
  type ProjectsTokenGraphql,
} from '#src/services/github-graphql/projects-token-graphql.ts';
import { GithubReadBudget } from '#src/services/github-read-budget/github-read-budget.ts';

const projectsPerPage = 20;

const githubFollowableProjectsPropsSchema = githubAppConfigSchema
  .pick({ appId: true, privateKey: true })
  .extend({
    request: z.custom<GithubRequest>((value) => value instanceof Function),
  });

/**
 * Lists the Projects of an organisation with an installation token, or of a personal account
 * with its owner's Projects token, `projectsPerPage` at a time, most recently updated first.
 * GitHub gives apps no access to the Projects a personal account owns, so a personal account
 * without a token is refused with `TrackerAccountUnsupportedError`.
 */
export class GithubFollowableProjects implements FollowableProjects {
  private readonly graphql: GithubGraphql;
  private readonly tokenGraphql: ProjectsTokenGraphql;

  constructor(props: z.input<typeof githubFollowableProjectsPropsSchema>) {
    const valid = githubFollowableProjectsPropsSchema.parse(props);
    this.graphql = new AppGithubGraphql(valid);
    this.tokenGraphql = new PersonalProjectsTokenGraphql({
      request: valid.request,
    });
  }

  async list(props: {
    installationId: string;
    account: { login: string; kind: 'organization' | 'user' };
    projectsToken?: string | undefined;
    after?: string | undefined;
  }): Promise<FollowableProjectPage> {
    const { account, projectsToken } = props;
    if (account.kind === 'user' && projectsToken === undefined) {
      throw new TrackerAccountUnsupportedError({
        provider: 'github',
        accountKind: account.kind,
      });
    }

    return GithubReadBudget.translated(async () => {
      const call =
        account.kind === 'user' && projectsToken !== undefined
          ? this.tokenGraphql.forToken(projectsToken)
          : await this.graphql.forInstallation(props.installationId);
      return GithubFollowableProjects.page({ call, ...props });
    });
  }

  private static async page(props: {
    call: GraphqlCall;
    account: { login: string; kind: 'organization' | 'user' };
    after?: string | undefined;
  }): Promise<FollowableProjectPage> {
    const { account } = props;
    const data = githubProjectChoicesDataSchema.parse(
      await props.call({
        query:
          account.kind === 'user'
            ? githubTrackerQueries.userProjectChoices
            : githubTrackerQueries.organizationProjectChoices,
        variables: {
          login: account.login,
          first: projectsPerPage,
          after: props.after ?? null,
        },
      }),
    );
    const connection = account.kind === 'user' ? data.user : data.organization;
    const { nodes, pageInfo } = connection?.projectsV2 ?? {
      nodes: [],
      pageInfo: { hasNextPage: false, endCursor: null },
    };
    return {
      projects: nodes.map((node) => ({ ...node, owner: account.login })),
      nextCursor: pageInfo.hasNextPage ? pageInfo.endCursor : null,
    };
  }
}
