import { createHmac } from 'node:crypto';

import { webhookDeliverySchema } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { JiraWebhooks } from '#src/services/jira-webhooks/jira-webhooks.ts';

const secret = "It's a Secret to Everybody";
const webhooks = new JiraWebhooks();

class Signed {
  static hex(text: string, key: string = secret): string {
    return createHmac('sha256', key).update(text).digest('hex');
  }

  static verify(
    props: {
      text?: string;
      headers?: Record<string, string | string[] | undefined>;
    } = {},
  ) {
    const text = props.text ?? '{"webhookEvent":"jira:issue_updated"}';
    return webhooks.verify({
      secret,
      headers: {
        'x-hub-signature': `sha256=${Signed.hex(text)}`,
        'x-atlassian-webhook-identifier': 'delivery-1',
        ...props.headers,
      },
      body: Buffer.from(text),
    });
  }
}

describe('JiraWebhooks', () => {
  it('accepts a signed delivery and names its event', async () => {
    const delivery = await Signed.verify();

    expect(webhookDeliverySchema.parse(delivery)).toEqual({
      deliveryId: 'delivery-1',
      event: 'jira:issue_updated',
      action: null,
      installationId: null,
      installationLifecycle: false,
      installationChange: null,
      payload: { webhookEvent: 'jira:issue_updated' },
    });
  });

  it('accepts the test vector Atlassian publishes', async () => {
    const delivery = await Signed.verify({
      text: 'Hello World!',
      headers: {
        'x-hub-signature':
          'sha256=a4771c39fbe90f317c7824e83ddef3caae9cb3d976c214ace1f2937e133263c9',
      },
    });

    expect(delivery).toMatchObject({ event: 'unknown', payload: null });
  });

  it.each(['[1]', '{"webhookEvent":', ''])(
    'reads no payload from the signed body %j',
    async (text) => {
      await expect(Signed.verify({ text })).resolves.toMatchObject({
        event: 'unknown',
        payload: null,
      });
    },
  );

  const body = '{"webhookEvent":"jira:issue_updated"}';
  const genuine = `sha256=${Signed.hex(body)}`;

  it.each([
    ['no signature', undefined],
    ['a repeated signature', [genuine, genuine]],
    ['a repeated signature joined by Node', `${genuine}, ${genuine}`],
    ['another method prefix', `sha1=${Signed.hex(body)}`],
    ['no method prefix', Signed.hex(body)],
    ['a short signature', genuine.slice(0, -2)],
    ['a signature that is not hex', `sha256=${'z'.repeat(64)}`],
    ['another secret', `sha256=${Signed.hex(body, 'other')}`],
  ])('rejects %s', async (_case, signature) => {
    await expect(
      Signed.verify({ headers: { 'x-hub-signature': signature } }),
    ).resolves.toBeNull();
  });

  it.each([
    ['no identifier', undefined],
    ['a repeated identifier', ['delivery-1', 'delivery-2']],
  ])('rejects %s', async (_case, identifier) => {
    await expect(
      Signed.verify({
        headers: { 'x-atlassian-webhook-identifier': identifier },
      }),
    ).resolves.toBeNull();
  });
});
