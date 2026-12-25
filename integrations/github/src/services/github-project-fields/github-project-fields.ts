import {
  type CustomFieldReader,
  type MappableField,
  maxFollowedProjects,
  TrackerAccountUnsupportedError,
  TrackerProjectUnreadableError,
} from '@dash/integrations-core';
import { z } from 'zod';

import { githubAppConfigSchema } from '#src/contracts/github-app-config.ts';
import { githubProjectFieldsDataSchema } from '#src/contracts/github-project-fields/github-project-fields-response.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { githubTrackerQueries } from '#src/contracts/github-tracker-queries.ts';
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

/** GitHub answers a deleted or hidden Project with these, which leave its node null. */
const unreadableProjectErrors = new Set(['NOT_FOUND', 'FORBIDDEN']);

const githubProjectFieldsPropsSchema = githubAppConfigSchema
  .pick({ appId: true, privateKey: true })
  .extend({
    request: z.custom<GithubRequest>((value) => value instanceof Function),
  });

const projectFieldsQuerySchema = z.object({
  installationId: z.string().min(1),
  account: z.object({ kind: z.enum(['organization', 'user']) }),
  projectsToken: z.string().min(1).optional(),
  projectIds: z.array(z.string().min(1)).max(maxFollowedProjects),
});

/**
 * Reads the single-select and date fields of Projects, one query per Project, one Project at a
 * time and under one read budget. An organization's Projects are read with the installation
 * token and a personal account's with its owner's `projectsToken`, since GitHub gives apps no
 * access to those.
 */
export class GithubProjectFields implements CustomFieldReader {
  private readonly graphql: GithubGraphql;
  private readonly tokenGraphql: ProjectsTokenGraphql;

  constructor(props: z.input<typeof githubProjectFieldsPropsSchema>) {
    const valid = githubProjectFieldsPropsSchema.parse(props);
    this.graphql = new AppGithubGraphql(valid);
    this.tokenGraphql = new PersonalProjectsTokenGraphql({
      request: valid.request,
    });
  }

  async listCustomFields(
    query: Parameters<CustomFieldReader['listCustomFields']>[0],
  ): Promise<MappableField[][]> {
    const { installationId, account, projectsToken, projectIds } =
      projectFieldsQuerySchema.parse(query);
    const personalToken =
      account.kind === 'organization' ? undefined : projectsToken;
    if (account.kind !== 'organization' && personalToken === undefined) {
      throw new TrackerAccountUnsupportedError({
        provider: 'github',
        accountKind: account.kind,
      });
    }

    return GithubReadBudget.translated(async () => {
      const call = new GithubReadBudget().meter(
        personalToken === undefined
          ? await this.graphql.forInstallation(installationId)
          : this.tokenGraphql.forToken(personalToken),
      );
      const fields: MappableField[][] = [];
      for (const projectId of projectIds) {
        fields.push(await GithubProjectFields.fieldsOf({ call, projectId }));
      }
      return fields;
    });
  }

  private static async fieldsOf(props: {
    call: GraphqlCall;
    projectId: string;
  }): Promise<MappableField[]> {
    const { node } = githubProjectFieldsDataSchema.parse(
      await props.call({
        query: githubTrackerQueries.projectFields,
        variables: { projectId: props.projectId },
        tolerate: unreadableProjectErrors,
      }),
    );
    if (node === null) {
      throw new TrackerProjectUnreadableError({
        provider: 'github',
        projectId: props.projectId,
      });
    }
    return node.fields;
  }
}
