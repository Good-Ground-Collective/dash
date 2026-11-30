import {
  type Capabilities,
  type Capability,
  CapabilitySet,
  followableWorkCapability,
  type Integration,
  siteCredentialCapability,
} from '@dash/integrations-core';
import { z } from 'zod';

import { JiraFollowableWorkSearch } from '#src/services/jira-followable-work/jira-followable-work-search.ts';
import { JiraSiteCredentialInspector } from '#src/services/jira-site-credential/jira-site-credential-inspector.ts';

export const jiraIntegrationPropsSchema = z.object({
  id: z.string().min(1),
});

/** Jira Cloud, read with a person's own email and API token. For now it offers the check Dash makes before it keeps a site's credentials, and the search for ideas and epics to follow. */
export class JiraIntegration implements Integration {
  readonly id: string;
  readonly provider = 'jira';
  private readonly capabilities: Capabilities;

  constructor(props: z.input<typeof jiraIntegrationPropsSchema>) {
    this.id = jiraIntegrationPropsSchema.parse(props).id;
    this.capabilities = CapabilitySet.empty()
      .with(siteCredentialCapability, new JiraSiteCredentialInspector())
      .with(followableWorkCapability, new JiraFollowableWorkSearch());
  }

  capability<T extends object>(capability: Capability<T>): T | undefined {
    return this.capabilities.get(capability);
  }
}
