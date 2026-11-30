import {
  type Capabilities,
  type Capability,
  CapabilitySet,
  type Integration,
  siteCredentialCapability,
} from '@dash/integrations-core';
import { z } from 'zod';

import { JiraSiteCredentialInspector } from '#src/services/jira-site-credential/jira-site-credential-inspector.ts';

export const jiraIntegrationPropsSchema = z.object({
  id: z.string().min(1),
});

/** Jira Cloud, read with a person's own email and API token. For now it offers only the check Dash makes before it keeps a site's credentials. */
export class JiraIntegration implements Integration {
  readonly id: string;
  readonly provider = 'jira';
  private readonly capabilities: Capabilities;

  constructor(props: z.input<typeof jiraIntegrationPropsSchema>) {
    this.id = jiraIntegrationPropsSchema.parse(props).id;
    this.capabilities = CapabilitySet.empty().with(
      siteCredentialCapability,
      new JiraSiteCredentialInspector(),
    );
  }

  capability<T extends object>(capability: Capability<T>): T | undefined {
    return this.capabilities.get(capability);
  }
}
