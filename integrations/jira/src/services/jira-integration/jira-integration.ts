import {
  type Capabilities,
  type Capability,
  CapabilitySet,
  dueWorkCapability,
  followableWorkCapability,
  followedWorkTrackerCapability,
  type Integration,
  siteCredentialCapability,
  siteMentionsCapability,
} from '@dash/integrations-core';
import { z } from 'zod';

import { HttpJiraDueWorkReader } from '#src/services/jira-due-work-reader/jira-due-work-reader.ts';
import { JiraFollowableWorkSearch } from '#src/services/jira-followable-work/jira-followable-work-search.ts';
import { JiraFollowedWorkTracker } from '#src/services/jira-followed-work/jira-followed-work-tracker.ts';
import { HttpJiraMentionReader } from '#src/services/jira-mention-reader/jira-mention-reader.ts';
import { JiraSiteCredentialInspector } from '#src/services/jira-site-credential/jira-site-credential-inspector.ts';

export const jiraIntegrationPropsSchema = z.object({
  id: z.string().min(1),
});

/** Jira Cloud, read with a person's own email and API token. It offers the check Dash makes before it keeps a site's credentials, the search for ideas and epics to follow, the followed ideas, epics and tickets, the work assigned to that person that is due soon, and the comments that mention that person. */
export class JiraIntegration implements Integration {
  readonly id: string;
  readonly provider = 'jira';
  private readonly capabilities: Capabilities;

  constructor(props: z.input<typeof jiraIntegrationPropsSchema>) {
    this.id = jiraIntegrationPropsSchema.parse(props).id;
    this.capabilities = CapabilitySet.empty()
      .with(siteCredentialCapability, new JiraSiteCredentialInspector())
      .with(dueWorkCapability, new HttpJiraDueWorkReader())
      .with(siteMentionsCapability, new HttpJiraMentionReader())
      .with(followableWorkCapability, new JiraFollowableWorkSearch())
      .with(followedWorkTrackerCapability, new JiraFollowedWorkTracker());
  }

  capability<T extends object>(capability: Capability<T>): T | undefined {
    return this.capabilities.get(capability);
  }
}
