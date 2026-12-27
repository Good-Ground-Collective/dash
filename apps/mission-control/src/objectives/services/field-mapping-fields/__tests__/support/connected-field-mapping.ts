import {
  type CustomFieldReader,
  type MappableField,
  type SiteFieldReader,
  TrackerAccountUnsupportedError,
} from '@dash/integrations-core';
import { z } from 'zod';

import { acmeInstallation } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import {
  archiveProject,
  InMemoryGithubProjectFollowRepository,
  launchProject,
} from '#src/connections/__tests__/support/github-project-follow-support.ts';
import { InMemoryConnectionRepository } from '#src/connections/__tests__/support/in-memory-connections.ts';
import {
  adaId,
  personalId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { TrackedFieldMappingFields } from '#src/objectives/services/field-mapping-fields/field-mapping-fields.ts';
import type { FieldMappingScope } from '#src/objectives/services/field-mapping-fields/field-mapping-source.ts';
import { GithubFieldMappingSource } from '#src/objectives/services/field-mapping-fields/github-field-mapping-source.ts';
import { JiraFieldMappingSource } from '#src/objectives/services/field-mapping-fields/jira-field-mapping-source.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export const jiraSiteId = personalId;

const projectFields = new Map<string, MappableField[]>([
  [
    launchProject.id,
    [{ id: 'PVTSSF_1', name: 'Priority', kind: 'choice', options: ['P1'] }],
  ],
  [
    archiveProject.id,
    [
      { id: 'PVTSSF_2', name: 'Priority', kind: 'choice', options: ['P2'] },
      { id: 'PVTF_2', name: 'Ship date', kind: 'date', options: [] },
    ],
  ],
]);

export const dueDate: MappableField = {
  id: 'duedate',
  name: 'Due date',
  kind: 'date',
  options: [],
};

const connectedFieldMappingPropsSchema = z.object({
  accountKind: z
    .enum(['organization', 'user'])
    .default('organization')
    .describe('The kind of account the GitHub installation is on.'),
  projectsToken: z
    .string()
    .nullable()
    .default(null)
    .describe('What the Projects token vault opens.'),
  siteCredentialsOpen: z
    .boolean()
    .default(true)
    .describe('Whether the Jira site’s stored token still opens.'),
});

/**
 * The field lister over Ada's acme installation, which follows two of acme's Projects, and her one
 * Jira site, with readers that answer from memory or fail with `failure`.
 */
export class ConnectedFieldMapping {
  failure: Error | null = null;
  readonly projectQueries: Parameters<
    CustomFieldReader['listCustomFields']
  >[0][] = [];
  readonly siteQueries: Parameters<SiteFieldReader['mappableFields']>[0][] = [];
  connectionId = '';
  private fields!: TrackedFieldMappingFields;
  private readonly setup: z.output<typeof connectedFieldMappingPropsSchema>;

  constructor(props: z.input<typeof connectedFieldMappingPropsSchema> = {}) {
    this.setup = connectedFieldMappingPropsSchema.parse(props);
  }

  /** A scope of the installation, whose connection id exists once it is connected. */
  async githubScope(scopeNodeId: string) {
    await this.connected();
    return { connectionId: this.connectionId, scopeNodeId };
  }

  jiraScope(scopeNodeId: string) {
    return { connectionId: jiraSiteId, scopeNodeId };
  }

  async list(
    props: Pick<FieldMappingScope, 'connectionId' | 'scopeNodeId'> & {
      workspaceId?: string;
    },
  ): Promise<readonly MappableField[]> {
    return (await this.trackedFields()).list({
      workspaceId: foundingWorkspaceId,
      ...props,
    });
  }

  /** The field lister itself, over the same installation and site. */
  async trackedFields(): Promise<TrackedFieldMappingFields> {
    await this.connected();
    return this.fields;
  }

  private async connected(): Promise<void> {
    if (this.connectionId !== '') {
      return;
    }
    const connections = new InMemoryConnectionRepository();
    const projectFollows = new InMemoryGithubProjectFollowRepository();
    const connection = await connections.saveOwned({
      provider: 'github',
      workspaceId: foundingWorkspaceId,
      connectedBy: adaId,
      installation: {
        ...acmeInstallation,
        account: {
          ...acmeInstallation.account,
          kind: this.setup.accountKind,
        },
      },
    });
    this.connectionId = connection.id;
    projectFollows.rows.set(connection.id, [launchProject, archiveProject]);

    const github = new GithubFieldMappingSource({
      provider: 'github',
      reader: this.projectReader(),
      connections,
      projectFollows,
      projectsTokens: { open: async () => this.setup.projectsToken },
    });
    const jira = new JiraFieldMappingSource({
      reader: this.siteReader(),
      vault: this.vault(),
    });
    this.fields = new TrackedFieldMappingFields({ sources: [github, jira] });
  }

  private projectReader(): CustomFieldReader {
    return {
      listCustomFields: async (query) => {
        this.projectQueries.push(query);
        if (this.failure !== null) {
          throw this.failure;
        }
        if (
          query.account.kind === 'user' &&
          query.projectsToken === undefined
        ) {
          throw new TrackerAccountUnsupportedError({
            provider: 'github',
            accountKind: query.account.kind,
          });
        }
        return query.projectIds.map((id) => projectFields.get(id) ?? []);
      },
    };
  }

  private siteReader(): SiteFieldReader {
    return {
      mappableFields: async (query) => {
        this.siteQueries.push(query);
        if (this.failure !== null) {
          throw this.failure;
        }
        return [dueDate];
      },
    };
  }

  private vault() {
    const credentials = {
      site: 'example.atlassian.net',
      email: 'ada@example.com',
      token: 'synthetic-token',
    };
    return {
      list: async ({ workspaceId }: { workspaceId: string }) =>
        workspaceId === foundingWorkspaceId
          ? [
              {
                connectionId: jiraSiteId,
                connectedBy: adaId,
                site: credentials.site,
                accountName: 'Ada',
                lastFour: 'oken',
                checkedAt: '2026-11-26T12:00:00.000Z',
                connectedAt: '2026-11-26T12:00:00.000Z',
              },
            ]
          : [],
      open: async () => (this.setup.siteCredentialsOpen ? credentials : null),
    };
  }
}
