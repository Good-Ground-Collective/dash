import {
  SiteAccessDeniedError,
  SiteCredentialsRejectedError,
  type SiteLogin,
  type SitePermission,
  type SitePermissionReader,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  jiraConnectionSchema,
  jiraFetchSchema,
} from '#src/contracts/jira-connection.ts';
import {
  jiraMyPermissionsSchema,
  jiraPermissionsQuery,
} from '#src/contracts/jira-service-site/jira-my-permissions.ts';

const provider = 'jira';

const jiraSitePermissionReaderPropsSchema = z.object({
  fetch: jiraFetchSchema,
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(10_000)
    .describe('How long Atlassian has to answer.'),
});

/**
 * Asks Jira, with `GET /rest/api/3/mypermissions`, which permissions a login of either kind has
 * in no project. Redirects are never followed, and no error holds the login.
 */
export class JiraSitePermissionReader implements SitePermissionReader {
  private readonly props: z.output<typeof jiraSitePermissionReaderPropsSchema>;

  constructor(props: z.input<typeof jiraSitePermissionReaderPropsSchema> = {}) {
    this.props = jiraSitePermissionReaderPropsSchema.parse(props);
  }

  async missing(
    props: { site: string } & SiteLogin,
  ): Promise<SitePermission[]> {
    const { site } = props;
    const response = await this.ask(props);
    if (response.status === 401) {
      throw new SiteCredentialsRejectedError({ provider, site });
    }
    if (response.status === 403) {
      throw new SiteAccessDeniedError({ provider, site });
    }

    const missing = jiraMyPermissionsSchema.safeParse(
      await response.json().catch(() => undefined),
    );
    if (!response.ok || !missing.success) {
      throw new SiteUnavailableError({ provider, site });
    }
    return missing.data;
  }

  private async ask(props: { site: string } & SiteLogin): Promise<Response> {
    const connection = jiraConnectionSchema.safeParse(props);
    if (!connection.success) {
      throw new SiteCredentialsRejectedError({ provider, site: props.site });
    }
    const { baseUrl, authorization } = connection.data;

    try {
      return await this.props.fetch(
        `${baseUrl}/rest/api/3/mypermissions?permissions=${jiraPermissionsQuery}`,
        {
          headers: { accept: 'application/json', authorization },
          redirect: 'manual',
          signal: AbortSignal.timeout(this.props.timeoutMs),
        },
      );
    } catch {
      throw new SiteUnavailableError({ provider, site: props.site });
    }
  }
}
