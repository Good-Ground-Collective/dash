import { createHmac, timingSafeEqual } from 'node:crypto';

import {
  type SiteWebhooks,
  type WebhookDelivery,
  type WebhookHeaders,
  webhookPayloadSchema,
} from '@dash/integrations-core';
import { z } from 'zod';

const signaturePrefix = 'sha256=';

/** A repeated header arrives as an array or joined by commas; neither is a genuine signature. */
const webhookHeadersSchema = z
  .object({
    'x-hub-signature': z.string().regex(/^sha256=[\da-f]{64}$/u),
    'x-atlassian-webhook-identifier': z.string().min(1),
  })
  .transform((headers) => ({
    signature: headers['x-hub-signature'],
    deliveryId: headers['x-atlassian-webhook-identifier'],
  }));

const eventSchema = z.string().min(1).catch('unknown');

const webhookBodySchema = z
  .string()
  .transform((text, context) => {
    try {
      return JSON.parse(text);
    } catch {
      context.addIssue({ code: 'custom', message: 'Expected a JSON body' });
      return z.NEVER;
    }
  })
  .pipe(webhookPayloadSchema)
  .transform((payload) => ({
    event: eventSchema.parse(payload['webhookEvent']),
    payload,
  }));

/**
 * Checks `X-Hub-Signature`, Jira's HMAC-SHA256 of the body bytes under the webhook's secret,
 * before reading the body. A signed body that is not a JSON object is still a delivery, of an
 * `unknown` event.
 */
export class JiraWebhooks implements SiteWebhooks {
  async verify(props: {
    secret: string;
    headers: WebhookHeaders;
    body: Uint8Array;
  }): Promise<WebhookDelivery | null> {
    const headers = webhookHeadersSchema.safeParse(props.headers);
    if (
      !headers.success ||
      !this.signed({ ...props, signature: headers.data.signature })
    ) {
      return null;
    }

    const body = webhookBodySchema.safeParse(
      Buffer.from(props.body).toString('utf8'),
    );
    const { event, payload } = body.success
      ? body.data
      : { event: eventSchema.parse(undefined), payload: null };
    return {
      deliveryId: headers.data.deliveryId,
      event,
      action: null,
      installationId: null,
      installationLifecycle: false,
      installationChange: null,
      payload,
    };
  }

  private signed(props: {
    secret: string;
    body: Uint8Array;
    signature: string;
  }): boolean {
    const expected = createHmac('sha256', props.secret)
      .update(props.body)
      .digest();
    const given = Buffer.from(
      props.signature.slice(signaturePrefix.length),
      'hex',
    );
    return timingSafeEqual(expected, given);
  }
}
