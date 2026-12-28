import type {
  FollowedWorkTracker,
  TrackerSnapshot,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { JiraFollowRepository } from '#src/connections/repositories/jira-follows/jira-follow-repository.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type { ObjectiveSyncTarget } from '#src/objectives/contracts/objective-records.ts';
import { ObjectiveJiraCredentialsUnreadableError } from '#src/objectives/errors.ts';
import type { ConnectionTracker } from '#src/objectives/services/connection-tracker/connection-tracker.ts';
import type { FieldMappingResolver } from '#src/objectives/services/field-mapping-resolver/field-mapping-resolver.ts';

const jiraConnectionTrackerPropsSchema = z.object({
  tracker: z.custom<FollowedWorkTracker>(),
  vault: z.custom<Pick<JiraSiteVault, 'open'>>(),
  follows: z.custom<Pick<JiraFollowRepository, 'keysOf'>>(),
  fieldMappings: z.custom<Pick<FieldMappingResolver, 'jiraFieldsOf'>>(),
});

/**
 * Reads the ideas and epics followed on one Jira site, with the email and API token stored for it
 * and the fields mapped for each space. A site that follows nothing reads as empty.
 */
export class JiraConnectionTracker implements ConnectionTracker {
  private readonly tracker: FollowedWorkTracker;
  private readonly vault: Pick<JiraSiteVault, 'open'>;
  private readonly follows: Pick<JiraFollowRepository, 'keysOf'>;
  private readonly fieldMappings: Pick<FieldMappingResolver, 'jiraFieldsOf'>;

  constructor(props: z.input<typeof jiraConnectionTrackerPropsSchema>) {
    const parsed = jiraConnectionTrackerPropsSchema.parse(props);
    this.tracker = parsed.tracker;
    this.vault = parsed.vault;
    this.follows = parsed.follows;
    this.fieldMappings = parsed.fieldMappings;
  }

  async read(target: ObjectiveSyncTarget): Promise<TrackerSnapshot> {
    const credentials = await this.vault.open({
      connectionId: target.connectionId,
    });
    if (credentials === null) {
      throw new ObjectiveJiraCredentialsUnreadableError({
        connectionId: target.connectionId,
      });
    }
    return this.tracker.read({
      ...credentials,
      followedKeys: await this.follows.keysOf({
        connectionId: target.connectionId,
      }),
      fieldMapping: await this.fieldMappings.jiraFieldsOf({
        workspaceId: target.workspaceId,
        connectionId: target.connectionId,
      }),
    });
  }
}
