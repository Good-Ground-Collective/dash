import { afterEach, describe, expect, it } from 'vitest';

import {
  adaId,
  ConnectionsHarness,
} from '#src/connections/__tests__/support/connections-harness.ts';

const harness = new ConnectionsHarness();

afterEach(async () => {
  harness.deliveries.deliveries.splice(0);
  await harness.stop();
});

class Webhook {
  static delivered(props: {
    provider: string;
    event: string;
    receivedAt: string;
  }): void {
    harness.deliveries.deliveries.push({
      provider: props.provider,
      deliveryId: `${props.provider}-${props.receivedAt}`,
      event: props.event,
      action: null,
      installationId: '42',
      installationLifecycle: false,
      installationChange: null,
      payload: {},
      dispatchPending: false,
      receivedAt: new Date(props.receivedAt),
    });
  }

  static async read(headers: Record<string, string>) {
    const app = await harness.start();
    return app.inject({ method: 'GET', url: '/api/github/webhook', headers });
  }
}

describe('GET /api/github/webhook', () => {
  it('gives the App’s page and no delivery before GitHub has made one', async () => {
    const response = await Webhook.read(ConnectionsHarness.cookie(adaId));

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      appUrl: expect.stringMatching(/\/app$/u),
      lastDeliveryAt: null,
      lastEvent: null,
    });
  });

  it('gives the newest GitHub delivery, leaving Jira’s out', async () => {
    Webhook.delivered({
      provider: 'github',
      event: 'pull_request',
      receivedAt: '2026-11-26T11:00:00.000Z',
    });
    Webhook.delivered({
      provider: 'github',
      event: 'issues',
      receivedAt: '2026-11-26T10:00:00.000Z',
    });
    Webhook.delivered({
      provider: 'jira',
      event: 'jira:issue_updated',
      receivedAt: '2026-11-26T11:30:00.000Z',
    });

    const response = await Webhook.read(ConnectionsHarness.cookie(adaId));

    expect(response.json()).toMatchObject({
      lastDeliveryAt: '2026-11-26T11:00:00.000Z',
      lastEvent: 'pull_request',
    });
  });

  it('refuses a signed-out caller', async () => {
    const response = await Webhook.read({});

    expect(response.statusCode).toBe(401);
  });
});
