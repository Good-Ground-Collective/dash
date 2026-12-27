import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ConnectionsHarness,
  fixedNow,
} from '#src/connections/__tests__/support/connections-harness.ts';
import { FakeSiteWebhooks } from '#src/connections/__tests__/support/jira-webhooks/jira-webhook-support.ts';
import { DbosWebhookDispatch } from '#src/connections/services/webhook-dispatch/webhook-dispatch.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let harness = new ConnectionsHarness();
const site = 'example-synthetic.atlassian.net';
const secret = 'synthetic-webhook-secret';
const payload = '{ "webhookEvent": "jira:issue_updated" }';
let hookId = '';

beforeEach(async () => {
  ConnectionsHarness.freezeClock();
  harness = new ConnectionsHarness();
  const held = await harness.jiraWebhookVault.hold({
    workspaceId: foundingWorkspaceId,
    site,
    secret,
  });
  hookId = held?.hookId ?? '';
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  await harness.stop();
});

class Deliveries {
  static async send(
    props: { hook?: string; body?: string; signedWith?: string } = {},
  ): Promise<{ statusCode: number; body: unknown }> {
    const app = await harness.start();
    const body = props.body ?? payload;
    const response = await app.inject({
      method: 'POST',
      url: `/integrations/jira/webhooks/${props.hook ?? hookId}`,
      headers: {
        'content-type': 'application/json',
        'x-hub-signature': FakeSiteWebhooks.sign({
          secret: props.signedWith ?? secret,
          text: body,
        }),
        'x-atlassian-webhook-identifier': 'delivery-1',
      },
      payload: body,
    });
    return { statusCode: response.statusCode, body: response.json() };
  }

  static lastDelivery() {
    const row = harness.jiraWebhookRows.rows.get(hookId);
    return { at: row?.lastDeliveryAt, event: row?.lastDeliveryEvent };
  }
}

describe('ConnectionsModule Jira webhooks', () => {
  it('records a signed delivery under its hook and site and answers 200', async () => {
    const response = await Deliveries.send();

    expect(response).toEqual({
      statusCode: 200,
      body: { deliveryId: `${hookId}:delivery-1`, status: 'recorded' },
    });
    expect(harness.deliveries.deliveries).toMatchObject([
      {
        provider: 'jira',
        deliveryId: `${hookId}:delivery-1`,
        event: 'jira:issue_updated',
        installationId: site,
        dispatchPending: false,
      },
    ]);
    expect(Deliveries.lastDelivery()).toEqual({
      at: fixedNow.toISOString(),
      event: 'jira:issue_updated',
    });
  });

  it('starts dispatch once for a delivery a module handles', async () => {
    const start = vi
      .spyOn(DbosWebhookDispatch.prototype, 'start')
      .mockResolvedValue();
    harness.webhookEvents.register({
      provider: 'jira',
      event: 'jira:issue_updated',
      actions: null,
      handle: async () => {},
    });

    const response = await Deliveries.send();

    expect(response.statusCode).toBe(200);
    expect(harness.deliveries.deliveries).toMatchObject([
      { deliveryId: `${hookId}:delivery-1`, dispatchPending: true },
    ]);
    expect(start.mock.calls).toMatchObject([
      [{ deliveryId: `${hookId}:delivery-1`, installationId: site }],
    ]);
  });

  it('answers a redelivery 200 without recording it twice', async () => {
    await Deliveries.send();

    const again = await Deliveries.send();

    expect(again).toEqual({
      statusCode: 200,
      body: { deliveryId: `${hookId}:delivery-1`, status: 'duplicate' },
    });
    expect(harness.deliveries.deliveries).toHaveLength(1);
  });

  it('records a signed body it cannot parse with no payload', async () => {
    const response = await Deliveries.send({ body: '{"webhookEvent":' });

    expect(response.statusCode).toBe(200);
    expect(harness.deliveries.deliveries).toMatchObject([
      { event: 'unknown', payload: null },
    ]);
  });
});

describe('ConnectionsModule Jira webhook rejections', () => {
  it('rejects a bad signature and records nothing', async () => {
    const response = await Deliveries.send({ signedWith: 'another secret' });

    expect(response).toMatchObject({
      statusCode: 401,
      body: { code: 'WEBHOOK_SIGNATURE_REJECTED' },
    });
    expect(harness.deliveries.deliveries).toEqual([]);
    expect(Deliveries.lastDelivery()).toEqual({ at: null, event: null });
  });

  it.each(['00000000-0000-4000-8000-0000000000f9', 'not-a-hook'])(
    'answers 404 for the unknown hook %s',
    async (hook) => {
      const response = await Deliveries.send({ hook });

      expect(response).toMatchObject({
        statusCode: 404,
        body: { code: 'WEBHOOK_NOT_FOUND' },
      });
      expect(harness.deliveries.deliveries).toEqual([]);
    },
  );
});
