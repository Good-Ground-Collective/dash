import {
  type InspectedSiteAccount,
  SiteAccessDeniedError,
  SiteCredentialsRejectedError,
  type SiteCredentialInspector,
  SiteNotFoundError,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { z } from 'zod';

import { atlassianSiteAddressSchema } from '#src/contracts/atlassian-site-address.ts';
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
 * Asks an Atlassian site who an email and API token act as, with `GET /rest/api/3/myself`
 * over Basic authentication. Redirects are never followed, so the credentials go only to
 * the site's own address: an unknown site answers with one, and reads as not found. 401 is
 * refused credentials, and 403 or an inactive account is no Jira access. The token appears
 * in no error.
 */
export class JiraSiteCredentialInspector implements SiteCredentialInspector {
  private readonly timeoutMs: number;

  constructor(
    props: z.input<typeof jiraSiteCredentialInspectorPropsSchema> = {},
  ) {
    this.timeoutMs =
      jiraSiteCredentialInspectorPropsSchema.parse(props).timeoutMs;
  }

  async inspect(props: {
    site: string;
    email: string;
    token: string;
  }): Promise<InspectedSiteAccount> {
    const parsedSite = atlassianSiteAddressSchema.safeParse(props.site);
    if (!parsedSite.success) {
      throw new SiteNotFoundError({ provider, site: props.site });
    }
    const site = parsedSite.data;

    const response = await this.ask({ ...props, site });
    if (response.status === 401) {
      throw new SiteCredentialsRejectedError({ provider, site });
    }
    if (response.status === 403) {
      throw new SiteAccessDeniedError({ provider, site });
    }
    if (
      response.status === 404 ||
      (response.status >= 300 && response.status < 400)
    ) {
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

  private async ask(props: {
    site: string;
    email: string;
    token: string;
  }): Promise<Response> {
    const basic = Buffer.from(`${props.email}:${props.token}`).toString(
      'base64',
    );
    try {
      return await fetch(`https://${props.site}/rest/api/3/myself`, {
        headers: {
          accept: 'application/json',
          authorization: `Basic ${basic}`,
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      if (unresolvedHostErrorSchema.safeParse(cause).success) {
        throw new SiteNotFoundError({ provider, site: props.site, cause });
      }
      throw new SiteUnavailableError({ provider, site: props.site, cause });
    }
  }
}
