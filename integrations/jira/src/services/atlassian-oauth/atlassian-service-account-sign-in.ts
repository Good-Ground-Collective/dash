import {
  ClientCredentialsRefusedError,
  type ClientCredentials,
  type ServiceAccountGrant,
  type ServiceAccountSignIn,
  SignInAnswerUnexpectedError,
  SignInTimedOutError,
  SignInUnreachableError,
  type SiteCloud,
  SiteUnavailableError,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  atlassianClientCredentialsAnswerSchema,
  atlassianClientCredentialsFormSchema,
} from '#src/contracts/atlassian-oauth/atlassian-client-credentials.ts';
import { atlassianSiteAddressSchema } from '#src/contracts/atlassian-site-address.ts';
import { jiraFetchSchema } from '#src/contracts/jira-connection.ts';
import { jiraTenantInfoSchema } from '#src/contracts/jira-service-site/jira-tenant-info.ts';

const provider = 'jira';
const tokenAddress = 'https://auth.atlassian.com/oauth/token';
const apiAddress = 'https://api.atlassian.com/ex/jira';
const longestLoginSeconds = 60 * 60;
/** Client errors that say to try again, not that the credentials are refused. */
const retryStatuses = new Set([408, 429]);

const jsonSchema = z.string().transform((text) => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
});

const atlassianServiceAccountSignInPropsSchema = z.object({
  fetch: jiraFetchSchema,
  timeoutMs: z
    .number()
    .int()
    .positive()
    .default(10_000)
    .describe('How long Atlassian has to answer each request.'),
});

/**
 * Atlassian's OAuth 2.0 client credentials for service accounts. A site's cloud id is read from
 * the site without a login. Redirects are never followed and no request is retried. A 4xx
 * answer to a token request, other than 408 and 429, is a refusal. A grant is said to last an
 * hour at most. Errors carry neither the request nor Atlassian's answer.
 */
export class AtlassianServiceAccountSignIn implements ServiceAccountSignIn {
  private readonly props: z.output<
    typeof atlassianServiceAccountSignInPropsSchema
  >;

  constructor(
    props: z.input<typeof atlassianServiceAccountSignInPropsSchema> = {},
  ) {
    this.props = atlassianServiceAccountSignInPropsSchema.parse(props);
  }

  async locate(props: { site: string }): Promise<SiteCloud> {
    const site = atlassianSiteAddressSchema.safeParse(props.site);
    if (!site.success) {
      throw new SiteUnavailableError({ provider, site: props.site });
    }

    const answer = await this.send(`https://${site.data}/_edge/tenant_info`, {
      method: 'GET',
      headers: { accept: 'application/json' },
    }).catch(() => null);
    const tenant = jiraTenantInfoSchema.safeParse(answer?.body);
    if (answer?.status !== 200 || !tenant.success) {
      throw new SiteUnavailableError({ provider, site: site.data });
    }
    const { cloudId } = tenant.data;
    return { cloudId, baseUrl: `${apiAddress}/${cloudId}` };
  }

  async signIn(props: ClientCredentials): Promise<ServiceAccountGrant> {
    const issuedAt = Date.now();
    const { status, body } = await this.send(tokenAddress, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: atlassianClientCredentialsFormSchema.parse(props),
    });

    if (status >= 400 && status < 500 && !retryStatuses.has(status)) {
      throw new ClientCredentialsRefusedError({ provider });
    }
    const answer = atlassianClientCredentialsAnswerSchema.safeParse(body);
    if (status !== 200 || !answer.success) {
      throw new SignInAnswerUnexpectedError({ provider, status });
    }
    const lifetime = Math.min(answer.data.expiresIn, longestLoginSeconds);
    return {
      accessToken: answer.data.accessToken,
      expiresAt: new Date(issuedAt + lifetime * 1000).toISOString(),
    };
  }

  /** The timeout covers reading the body as well as waiting for the answer to start. A body that is not JSON reads as undefined. */
  private async send(
    address: string,
    request: RequestInit,
  ): Promise<{ status: number; body: unknown }> {
    const signal = AbortSignal.timeout(this.props.timeoutMs);

    try {
      const response = await this.props.fetch(address, {
        ...request,
        redirect: 'manual',
        signal,
      });
      const text = await response.text();
      return { status: response.status, body: jsonSchema.parse(text) };
    } catch {
      if (signal.aborted) {
        throw new SignInTimedOutError({ provider });
      }
      throw new SignInUnreachableError({ provider });
    }
  }
}
