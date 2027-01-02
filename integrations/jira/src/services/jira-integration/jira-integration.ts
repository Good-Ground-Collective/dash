import {
  type Capabilities,
  type Capability,
  CapabilitySet,
  followableWorkCapability,
  followedWorkTrackerCapability,
  type Integration,
  serviceAccountSignInCapability,
  siteCredentialCapability,
  siteFieldsCapability,
  siteMentionsCapability,
  sitePermissionsCapability,
  siteWebhookAdministrationCapability,
  siteWebhooksCapability,
} from '@dash/integrations-core';
import { z } from 'zod';

import { AtlassianServiceAccountSignIn } from '#src/services/atlassian-oauth/atlassian-service-account-sign-in.ts';
import { JiraFollowableWorkSearch } from '#src/services/jira-followable-work/jira-followable-work-search.ts';
import { JiraFollowedWorkTracker } from '#src/services/jira-followed-work/jira-followed-work-tracker.ts';
import { HttpJiraMentionReader } from '#src/services/jira-mention-reader/jira-mention-reader.ts';
import { JiraSiteCredentialInspector } from '#src/services/jira-site-credential/jira-site-credential-inspector.ts';
import { JiraSiteFieldReader } from '#src/services/jira-site-fields/jira-site-field-reader.ts';
import { JiraSitePermissionReader } from '#src/services/jira-site-permissions/jira-site-permission-reader.ts';
import { JiraWebhookAdministration } from '#src/services/jira-admin-webhooks/jira-webhook-administration.ts';
import { JiraWebhooks } from '#src/services/jira-webhooks/jira-webhooks.ts';

export const jiraIntegrationPropsSchema = z.object({
  id: z.string().min(1),
});

/**
 * Jira Cloud, read with an email and API token or with an access token. It offers the check Dash
 * makes of a site's login, the search for ideas and epics to follow, the followed ideas, epics
 * and tickets, the comments that mention a person, a site's mappable fields, the registration of
 * a site webhook by a Jira admin, which takes only an email and API token, the check of its
 * deliveries, the sign-in of a service account, and the permissions a login lacks.
 */
export class JiraIntegration implements Integration {
  readonly id: string;
  readonly provider = 'jira';
  private readonly capabilities: Capabilities;

  constructor(props: z.input<typeof jiraIntegrationPropsSchema>) {
    this.id = jiraIntegrationPropsSchema.parse(props).id;
    this.capabilities = CapabilitySet.empty()
      .with(siteCredentialCapability, new JiraSiteCredentialInspector())
      .with(serviceAccountSignInCapability, new AtlassianServiceAccountSignIn())
      .with(sitePermissionsCapability, new JiraSitePermissionReader())
      .with(siteMentionsCapability, new HttpJiraMentionReader())
      .with(followableWorkCapability, new JiraFollowableWorkSearch())
      .with(followedWorkTrackerCapability, new JiraFollowedWorkTracker())
      .with(siteFieldsCapability, new JiraSiteFieldReader())
      .with(siteWebhooksCapability, new JiraWebhooks())
      .with(
        siteWebhookAdministrationCapability,
        new JiraWebhookAdministration(),
      );
  }

  capability<T extends object>(capability: Capability<T>): T | undefined {
    return this.capabilities.get(capability);
  }
}
