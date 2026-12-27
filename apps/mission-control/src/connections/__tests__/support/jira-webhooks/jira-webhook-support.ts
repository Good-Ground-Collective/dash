import { createHmac } from 'node:crypto';

import type {
  SiteWebhooks,
  WebhookDelivery,
  WebhookHeaders,
} from '@dash/integrations-core';
import { z } from 'zod';

import type {
  JiraSiteWebhookRepository,
  StoredJiraSiteWebhook,
} from '#src/connections/repositories/jira-site-webhooks/jira-site-webhook-repository.ts';

const headersSchema = z.object({
  'x-hub-signature': z.string(),
  'x-atlassian-webhook-identifier': z.string().min(1),
});

const payloadSchema = z
  .string()
  .transform((text, context) => {
    try {
      return JSON.parse(text);
    } catch {
      context.addIssue({ code: 'custom', message: 'Expected a JSON body' });
      return z.NEVER;
    }
  })
  .pipe(z.object({ webhookEvent: z.string() }))
  .catch({ webhookEvent: 'unknown' });

/**
 * Accepts a body whose signature is its HMAC under the hook's secret, as Jira signs it, and
 * reads only the event's name.
 */
export class FakeSiteWebhooks implements SiteWebhooks {
  async verify(props: {
    secret: string;
    headers: WebhookHeaders;
    body: Uint8Array;
  }): Promise<WebhookDelivery | null> {
    const headers = headersSchema.safeParse(props.headers);
    const text = Buffer.from(props.body).toString('utf8');
    if (
      !headers.success ||
      headers.data['x-hub-signature'] !==
        FakeSiteWebhooks.sign({ secret: props.secret, text })
    ) {
      return null;
    }

    const { webhookEvent } = payloadSchema.parse(text);
    return {
      deliveryId: headers.data['x-atlassian-webhook-identifier'],
      event: webhookEvent,
      action: null,
      installationId: null,
      installationLifecycle: false,
      installationChange: null,
      payload: webhookEvent === 'unknown' ? null : { webhookEvent },
    };
  }

  static sign(props: { secret: string; text: string }): string {
    const digest = createHmac('sha256', props.secret).update(props.text);
    return `sha256=${digest.digest('hex')}`;
  }
}

/** Site webhooks in memory, with the same rules as the database: one for each workspace and site. */
export class InMemoryJiraSiteWebhookRepository implements JiraSiteWebhookRepository {
  readonly rows = new Map<string, StoredJiraSiteWebhook>();

  async findByHook(props: {
    hookId: string;
  }): Promise<StoredJiraSiteWebhook | null> {
    return this.rows.get(props.hookId) ?? null;
  }

  async findBySite(props: {
    workspaceId: string;
    site: string;
  }): Promise<StoredJiraSiteWebhook | null> {
    return (
      [...this.rows.values()].find(
        (row) =>
          row.workspaceId === props.workspaceId && row.site === props.site,
      ) ?? null
    );
  }

  async save(props: {
    hookId: string;
    workspaceId: string;
    site: string;
    sealedSecret: string;
  }): Promise<StoredJiraSiteWebhook | null> {
    const existing = await this.findBySite(props);
    if (existing !== null && existing.hookId !== props.hookId) {
      return null;
    }
    const stored: StoredJiraSiteWebhook =
      existing === null
        ? {
            ...props,
            jiraWebhookId: null,
            registeredBy: null,
            registeredAt: null,
            rotatedAt: null,
            lastDeliveryAt: null,
            lastDeliveryEvent: null,
          }
        : {
            ...existing,
            sealedSecret: props.sealedSecret,
            rotatedAt: new Date().toISOString(),
          };
    this.rows.set(props.hookId, stored);
    return stored;
  }

  async markDelivered(props: {
    hookId: string;
    at: Date;
    event: string;
  }): Promise<void> {
    this.change(props.hookId, {
      lastDeliveryAt: props.at.toISOString(),
      lastDeliveryEvent: props.event,
    });
  }

  async setRegistration(props: {
    hookId: string;
    jiraWebhookId: string;
    registeredBy: string;
    at: Date;
  }): Promise<void> {
    this.change(props.hookId, {
      jiraWebhookId: props.jiraWebhookId,
      registeredBy: props.registeredBy,
      registeredAt: props.at.toISOString(),
    });
  }

  private change(
    hookId: string,
    changes: Partial<StoredJiraSiteWebhook>,
  ): void {
    const row = this.rows.get(hookId);
    if (row !== undefined) {
      this.rows.set(hookId, { ...row, ...changes });
    }
  }
}
