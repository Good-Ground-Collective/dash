import type {
  SiteWebhookAdmin,
  SiteWebhookAdministration,
} from '@dash/integrations-core';
import { z } from 'zod';

import { jiraFetchSchema } from '#src/contracts/jira-connection.ts';
import { JiraAdminWebhooks } from '#src/services/jira-admin-webhooks/jira-admin-webhooks.ts';

const jiraWebhookAdministrationPropsSchema = z.object({
  fetch: jiraFetchSchema,
});

/** Signs each person in to their Jira site's webhooks with their own email and API token. */
export class JiraWebhookAdministration implements SiteWebhookAdministration {
  private readonly fetcher: typeof fetch;

  constructor(
    props: z.input<typeof jiraWebhookAdministrationPropsSchema> = {},
  ) {
    this.fetcher = jiraWebhookAdministrationPropsSchema.parse(props).fetch;
  }

  signedIn(props: {
    site: string;
    email: string;
    token: string;
  }): SiteWebhookAdmin {
    return new JiraAdminWebhooks({ ...props, fetch: this.fetcher });
  }
}
