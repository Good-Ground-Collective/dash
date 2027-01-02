import {
  type InspectedSiteAccount,
  SiteAccessDeniedError,
  SiteAccountNotFoundError,
  SiteCredentialsRejectedError,
  type SiteCredentialInspector,
  type SiteLogin,
  SiteNotFoundError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { z } from 'zod';

import { atlassianSiteAddressSchema } from '#src/contracts/atlassian-site-address.ts';
import {
  jiraBaseUrlSchema,
  type JiraConnection,
  jiraConnectionSchema,
} from '#src/contracts/jira-connection.ts';
import {
  jiraMyselfSchema,
  unresolvedHostErrorSchema,
} from '#src/contracts/jira-myself.ts';

const provider = 'jira';

const jiraSiteCredentialInspectorPropsSchema = z.object({
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(10_000)
    .describe('How long Atlassian has to answer before the check gives up.'),
});

/**
 * Asks Jira who a login acts as, with `GET /rest/api/3/myself`: an email and API token over
 * Basic authentication at the site's own address, or an access token at the address that came
 * with it. Redirects are never followed, so the login goes only to the address asked: an
 * unknown site answers with one, and reads as not found. An address outside Atlassian, and a
 * login that can't be sent, are refused without asking. 401 is refused credentials, and 403 or
 * an inactive account is no Jira access. The token appears in no error. With an access token
 * the answer does not prove that the address belongs to `site`.
 */
export class JiraSiteCredentialInspector implements SiteCredentialInspector {
  private readonly timeoutMs: number;

  constructor(
    props: z.input<typeof jiraSiteCredentialInspectorPropsSchema> = {},
  ) {
    this.timeoutMs =
      jiraSiteCredentialInspectorPropsSchema.parse(props).timeoutMs;
  }

  async inspect(
    props: { site: string } & SiteLogin,
  ): Promise<InspectedSiteAccount> {
    const parsedSite = atlassianSiteAddressSchema.safeParse(props.site);
    if (!parsedSite.success) {
      throw new SiteNotFoundError({ provider, site: props.site });
    }
    const site = parsedSite.data;
    const connection = JiraSiteCredentialInspector.connection({
      ...props,
      site,
    });

    const response = await this.ask(connection);
    if (response.status === 401) {
      throw new SiteCredentialsRejectedError({ provider, site });
    }
    if (response.status === 403) {
      throw new SiteAccessDeniedError({ provider, site });
    }
    if (response.status === 404) {
      throw new SiteAccountNotFoundError({ provider, site });
    }
    if (response.status >= 300 && response.status < 400) {
      throw new SiteNotFoundError({ provider, site });
    }
    if (!response.ok) {
      throw new SiteUnavailableError({ provider, site });
    }

    const myself = jiraMyselfSchema.safeParse(
      await response.json().catch(() => undefined),
    );
    if (!myself.success) {
      throw new SiteNotFoundError({ provider, site, cause: myself.error });
    }
    if (!myself.data.active) {
      throw new SiteAccessDeniedError({ provider, site });
    }
    return {
      site,
      accountId: myself.data.accountId,
      accountName: myself.data.displayName,
    };
  }

  private async ask(connection: JiraConnection): Promise<Response> {
    const { site, baseUrl, authorization } = connection;
    try {
      return await fetch(`${baseUrl}/rest/api/3/myself`, {
        headers: {
          accept: 'application/json',
          authorization,
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      if (unresolvedHostErrorSchema.safeParse(cause).success) {
        throw new SiteNotFoundError({ provider, site, cause });
      }
      throw new SiteUnavailableError({ provider, site, cause });
    }
  }

  private static connection(
    props: { site: string } & SiteLogin,
  ): JiraConnection {
    if (
      'baseUrl' in props &&
      !jiraBaseUrlSchema.safeParse(props.baseUrl).success
    ) {
      throw new SiteNotFoundError({ provider, site: props.site });
    }

    const connection = jiraConnectionSchema.safeParse(props);
    if (!connection.success) {
      throw new SiteCredentialsRejectedError({
        provider,
        site: props.site,
        cause: connection.error,
      });
    }
    return connection.data;
  }
}
