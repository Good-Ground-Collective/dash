import {
  JiraAdminRequiredError,
  SiteCredentialsRejectedError,
  SiteNotFoundError,
  SiteUnavailableError,
  type SiteWebhookAdmin,
  type SiteWebhookDefinition,
  type SiteWebhookRegistration,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  jiraAdminWebhookBodySchema,
  jiraAdminWebhookSchema,
  jiraCreatedWebhookSchema,
} from '#src/contracts/jira-admin-webhooks/jira-admin-webhook.ts';
import {
  jiraApiTokenConnectionSchema,
  jiraFetchSchema,
} from '#src/contracts/jira-connection.ts';
import { unresolvedHostErrorSchema } from '#src/contracts/jira-myself.ts';

const provider = 'jira';

const webhooksPath = '/rest/webhooks/1.0/webhook';

const jiraAdminWebhooksPropsSchema = jiraApiTokenConnectionSchema.and(
  z.object({
    fetch: jiraFetchSchema,
    timeoutMs: z
      .number()
      .int()
      .positive()
      .default(10_000)
      .describe('How long Atlassian has to answer before the call gives up.'),
  }),
);

/**
 * A site's webhooks through Jira's admin REST API, which takes an email and API token but only
 * from someone with the Administer Jira permission. The dynamic webhook API is for Connect and
 * OAuth apps, so it can't be used with them. Redirects are never followed, so the credentials
 * go only to the site's own address. The token and the secret appear in no error.
 */
export class JiraAdminWebhooks implements SiteWebhookAdmin {
  private readonly site: string;
  private readonly baseUrl: string;
  private readonly authorization: string;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: z.input<typeof jiraAdminWebhooksPropsSchema>) {
    const parsed = jiraAdminWebhooksPropsSchema.parse(props);
    this.site = parsed.site;
    this.baseUrl = parsed.baseUrl;
    this.authorization = parsed.authorization;
    this.fetcher = parsed.fetch;
    this.timeoutMs = parsed.timeoutMs;
  }

  async register(props: SiteWebhookDefinition): Promise<{ webhookId: string }> {
    const response = await this.ask({
      method: 'POST',
      path: webhooksPath,
      body: jiraAdminWebhookBodySchema.parse(props),
    });
    return this.answer({ response, schema: jiraCreatedWebhookSchema });
  }

  async get(props: { webhookId: string }): Promise<SiteWebhookRegistration> {
    const response = await this.ask({
      method: 'GET',
      path: this.pathOf(props),
    });
    return this.answer({ response, schema: jiraAdminWebhookSchema });
  }

  async rotate(
    props: SiteWebhookDefinition & { webhookId: string },
  ): Promise<void> {
    await this.ask({
      method: 'PUT',
      path: this.pathOf(props),
      body: jiraAdminWebhookBodySchema.parse(props),
    });
  }

  async remove(props: { webhookId: string }): Promise<void> {
    await this.ask({ method: 'DELETE', path: this.pathOf(props) });
  }

  private pathOf(props: { webhookId: string }): string {
    return `${webhooksPath}/${encodeURIComponent(props.webhookId)}`;
  }

  /** Sends the request and answers only a successful response. */
  private async ask(props: {
    method: 'POST' | 'GET' | 'PUT' | 'DELETE';
    path: string;
    body?: z.output<typeof jiraAdminWebhookBodySchema>;
  }): Promise<Response> {
    const response = await this.send(props);
    const where = { provider, site: this.site };
    if (response.status === 401) {
      throw new SiteCredentialsRejectedError(where);
    }
    if (response.status === 403) {
      throw new JiraAdminRequiredError(where);
    }
    if (
      response.status === 404 ||
      (response.status >= 300 && response.status < 400)
    ) {
      throw new SiteNotFoundError(where);
    }
    if (!response.ok) {
      throw new SiteUnavailableError(where);
    }
    return response;
  }

  private async send(props: {
    method: string;
    path: string;
    body?: z.output<typeof jiraAdminWebhookBodySchema>;
  }): Promise<Response> {
    try {
      return await this.fetcher(`${this.baseUrl}${props.path}`, {
        method: props.method,
        headers: {
          accept: 'application/json',
          authorization: this.authorization,
          ...(props.body !== undefined && {
            'content-type': 'application/json',
          }),
        },
        ...(props.body !== undefined && { body: JSON.stringify(props.body) }),
        redirect: 'manual',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      const where = { provider, site: this.site, cause };
      if (unresolvedHostErrorSchema.safeParse(cause).success) {
        throw new SiteNotFoundError(where);
      }
      throw new SiteUnavailableError(where);
    }
  }

  private async answer<Schema extends z.ZodType>(props: {
    response: Response;
    schema: Schema;
  }): Promise<z.output<Schema>> {
    const parsed = props.schema.safeParse(
      await props.response.json().catch(() => undefined),
    );
    if (!parsed.success) {
      throw new SiteUnavailableError({
        provider,
        site: this.site,
        cause: parsed.error,
      });
    }
    return parsed.data;
  }
}
