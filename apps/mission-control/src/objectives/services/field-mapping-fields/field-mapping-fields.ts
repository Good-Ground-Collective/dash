import {
  customFieldsCapability,
  type IntegrationRegistry,
  type MappableField,
  siteFieldsCapability,
} from '@dash/integrations-core';
import { z } from 'zod';

import { DrizzleConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type { ProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import { StoredFollows } from '#src/connections/services/stored-follows/stored-follows.ts';
import { FieldMappingConnectionNotFoundError } from '#src/objectives/errors.ts';
import type {
  FieldMappingScope,
  FieldMappingSource,
} from '#src/objectives/services/field-mapping-fields/field-mapping-source.ts';
import { GithubFieldMappingSource } from '#src/objectives/services/field-mapping-fields/github-field-mapping-source.ts';
import { JiraFieldMappingSource } from '#src/objectives/services/field-mapping-fields/jira-field-mapping-source.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** What a person can map priority and due date to, read from the tracker each time it is asked. */
export interface FieldMappingFields {
  list(scope: FieldMappingScope): Promise<readonly MappableField[]>;
}

const trackedFieldMappingFieldsPropsSchema = z.object({
  sources: z.array(z.custom<FieldMappingSource>()),
});

export class TrackedFieldMappingFields implements FieldMappingFields {
  private readonly sources: readonly FieldMappingSource[];

  constructor(props: z.input<typeof trackedFieldMappingFieldsPropsSchema>) {
    this.sources = trackedFieldMappingFieldsPropsSchema.parse(props).sources;
  }

  async list(scope: FieldMappingScope): Promise<readonly MappableField[]> {
    for (const source of this.sources) {
      const fields = await source.fieldsOf(scope);
      if (fields !== null) {
        return fields;
      }
    }
    throw new FieldMappingConnectionNotFoundError({
      connectionId: scope.connectionId,
    });
  }

  /**
   * Wires each provider's field reader to the stored connections. Jira is left out while its tokens
   * are off.
   */
  static on(props: {
    database: Database;
    integrations: { registry: IntegrationRegistry };
    vaults: {
      projectsTokens: Pick<ProjectsTokenVault, 'open'> | null;
      jiraSites: Pick<JiraSiteVault, 'list' | 'open'> | null;
    };
  }): TrackedFieldMappingFields {
    const { database, vaults } = props;
    const { registry } = props.integrations;
    const connections = new DrizzleConnectionRepository({ database });
    const projectFollows = new StoredFollows({ database }).githubProjects;
    const jiraVault = vaults.jiraSites;

    const github = registry.offering(customFieldsCapability).map(
      ({ integration, implementation }) =>
        new GithubFieldMappingSource({
          provider: integration.provider,
          reader: implementation,
          connections,
          projectFollows,
          projectsTokens: vaults.projectsTokens,
        }),
    );
    const jira =
      jiraVault === null
        ? []
        : registry.offering(siteFieldsCapability).map(
            ({ implementation }) =>
              new JiraFieldMappingSource({
                reader: implementation,
                vault: jiraVault,
              }),
          );

    return new TrackedFieldMappingFields({ sources: [...github, ...jira] });
  }
}
