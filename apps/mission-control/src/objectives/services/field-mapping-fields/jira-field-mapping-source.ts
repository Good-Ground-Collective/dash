import type { MappableField, SiteFieldReader } from '@dash/integrations-core';
import { z } from 'zod';

import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import { ObjectiveJiraCredentialsUnreadableError } from '#src/objectives/errors.ts';
import type {
  FieldMappingScope,
  FieldMappingSource,
} from '#src/objectives/services/field-mapping-fields/field-mapping-source.ts';
import { TrackerFieldFailure } from '#src/objectives/services/field-mapping-fields/tracker-field-failure.ts';

const jiraFieldMappingSourcePropsSchema = z.object({
  reader: z.custom<SiteFieldReader>(),
  vault: z.custom<Pick<JiraSiteVault, 'list' | 'open'>>(),
});

/**
 * The fields of one space on a Jira site of the workspace, listed with the token stored for the
 * site. Any member may map them, whoever added it.
 */
export class JiraFieldMappingSource implements FieldMappingSource {
  private readonly reader: SiteFieldReader;
  private readonly vault: Pick<JiraSiteVault, 'list' | 'open'>;

  constructor(props: z.input<typeof jiraFieldMappingSourcePropsSchema>) {
    const parsed = jiraFieldMappingSourcePropsSchema.parse(props);
    this.reader = parsed.reader;
    this.vault = parsed.vault;
  }

  async fieldsOf(
    scope: FieldMappingScope,
  ): Promise<readonly MappableField[] | null> {
    const { connectionId } = scope;
    const sites = await this.vault.list(scope);
    if (!sites.some((site) => site.connectionId === connectionId)) {
      return null;
    }

    const credentials = await this.vault.open({ connectionId });
    if (credentials === null) {
      throw new ObjectiveJiraCredentialsUnreadableError({ connectionId });
    }

    try {
      return await this.reader.mappableFields({
        ...credentials,
        spaceKey: scope.scopeNodeId.toUpperCase(),
      });
    } catch (cause) {
      throw TrackerFieldFailure.of(cause);
    }
  }
}
