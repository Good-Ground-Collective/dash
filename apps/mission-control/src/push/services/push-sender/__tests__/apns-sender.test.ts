import type { Notification } from 'apns2';
import { type ApnsClient } from 'apns2';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PushNotification } from '#src/push/contracts/push-notification.ts';
import {
  apnsPayloadByteLimit,
  notificationTimeToLiveSeconds,
} from '#src/push/definitions/push-limits/push-limits.ts';
import { PushDeliveryFailedError } from '#src/push/errors.ts';
import { ApnsEnvironmentValues } from '#src/platform/definitions/config/__tests__/support/apns-environment-values.ts';
import { RefusedApnsErrors } from '#src/push/services/push-sender/__tests__/support/refused-apns-errors.ts';
import { ClientApnsSender } from '#src/push/services/push-sender/apns-sender.ts';

class FakeApnsClient implements Pick<ApnsClient, 'send'> {
  readonly sent: Notification[] = [];
  failure: Error | null = null;

  async send(notification: Notification) {
    this.sent.push(notification);
    if (this.failure !== null) {
      throw this.failure;
    }
    return { notification, statusCode: 200 as const, headers: {} };
  }
}

const bundleId = 'studio.doublel.dash';
const apnsToken = 'b'.repeat(64);
const notification: PushNotification = {
  title: 'Planner',
  body: 'Ship it?',
  url: 'https://dash.doublel.studio/needs-you/1',
};

let sandbox: FakeApnsClient;
let production: FakeApnsClient;
let sender: ClientApnsSender;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  sandbox = new FakeApnsClient();
  production = new FakeApnsClient();
  sender = new ClientApnsSender({
    clients: { sandbox, production },
    bundleId,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ClientApnsSender routing', () => {
  it('sends a sandbox registration through the sandbox client', async () => {
    const outcome = await sender.send({
      registration: { apnsToken, environment: 'sandbox' },
      notification,
    });

    expect(outcome).toBe('delivered');
    expect(sandbox.sent).toHaveLength(1);
    expect(production.sent).toHaveLength(0);
  });

  it('sends a production registration through the production client', async () => {
    await sender.send({
      registration: { apnsToken, environment: 'production' },
      notification,
    });

    expect(production.sent).toHaveLength(1);
    expect(sandbox.sent).toHaveLength(0);
  });

  it('sends an alert to the device with the app as topic and a link to open', async () => {
    await sender.send({
      registration: { apnsToken, environment: 'sandbox' },
      notification,
    });

    const [sent] = sandbox.sent;
    expect(sent?.deviceToken).toBe(apnsToken);
    expect(sent?.options.topic).toBe(bundleId);
    expect(sent?.pushType).toBe('alert');
    expect(sent?.buildApnsOptions()).toMatchObject({
      aps: { alert: { title: 'Planner', body: 'Ship it?' } },
      url: notification.url,
    });
  });
});

describe('ClientApnsSender notification', () => {
  it('expires the notification after the time to live', async () => {
    await sender.send({
      registration: { apnsToken, environment: 'sandbox' },
      notification,
    });

    expect(sandbox.sent[0]?.options.expiration).toBe(
      Date.parse('2026-01-01T00:00:00Z') / 1000 + notificationTimeToLiveSeconds,
    );
  });

  it('marks the notification mutable when it has an image', async () => {
    const image = 'https://dash.doublel.studio/thumb.png';

    await sender.send({
      registration: { apnsToken, environment: 'sandbox' },
      notification,
    });
    await sender.send({
      registration: { apnsToken, environment: 'sandbox' },
      notification: { ...notification, image },
    });

    expect(sandbox.sent[0]?.options.mutableContent).toBe(false);
    expect(sandbox.sent[1]?.options.mutableContent).toBe(true);
    expect(sandbox.sent[1]?.buildApnsOptions()).toMatchObject({ image });
  });

  it('reads a 410 as the device being gone', async () => {
    sandbox.failure = RefusedApnsErrors.with(410, 'Unregistered');

    await expect(
      sender.send({
        registration: { apnsToken, environment: 'sandbox' },
        notification,
      }),
    ).resolves.toBe('gone');
  });

  it('reads a refusal that a retry cannot change as refused', async () => {
    production.failure = RefusedApnsErrors.with(400, 'BadTopic');

    await expect(
      sender.send({
        registration: { apnsToken, environment: 'production' },
        notification,
      }),
    ).resolves.toBe('refused');
  });

  it('throws a failure to try again on a 503', async () => {
    sandbox.failure = RefusedApnsErrors.with(503, 'ServiceUnavailable');

    await expect(
      sender.send({
        registration: { apnsToken, environment: 'sandbox' },
        notification,
      }),
    ).rejects.toBeInstanceOf(PushDeliveryFailedError);
  });
});

describe('ClientApnsSender rich notification', () => {
  const rich: PushNotification = {
    ...notification,
    itemId: 'item-1',
    questionId: 'question-1',
    kind: 'needs_input',
    category: 'QUESTION_SINGLE_SELECT',
    threadId: 'reporter:session',
    collapseId: 'item-1',
    answer: { questionId: 'question-1', options: ['Yes', 'No'] },
  };

  it('maps the category, thread and collapse id and carries the item beside aps', async () => {
    await sender.send({
      registration: { apnsToken, environment: 'sandbox' },
      notification: rich,
    });

    const [sent] = sandbox.sent;
    expect(sent?.options.collapseId).toBe('item-1');
    expect(sent?.buildApnsOptions()).toMatchObject({
      aps: {
        category: 'QUESTION_SINGLE_SELECT',
        'thread-id': 'reporter:session',
        'mutable-content': 1,
      },
      itemId: 'item-1',
      questionId: 'question-1',
      kind: 'needs_input',
      answer: { questionId: 'question-1', options: ['Yes', 'No'] },
      url: notification.url,
    });
  });

  it('expires a permission ask when it expires', async () => {
    await sender.send({
      registration: { apnsToken, environment: 'sandbox' },
      notification: { ...rich, expiresAt: '2026-01-01T00:05:00.000Z' },
    });

    expect(sandbox.sent[0]?.options.expiration).toBe(
      Date.parse('2026-01-01T00:05:00Z') / 1000,
    );
  });
});

describe('ClientApnsSender expiry and size', () => {
  const rich: PushNotification = {
    ...notification,
    itemId: 'item-1',
    questionId: 'question-1',
    collapseId: 'item-1',
  };

  it('sets no collapse id when the notification has none', async () => {
    await sender.send({
      registration: { apnsToken, environment: 'sandbox' },
      notification,
    });

    expect(sandbox.sent[0]?.options.collapseId).toBeUndefined();
  });

  it('trims a four-option ask of 200-character labels to fit 4 KB, keeping the item, question and link', async () => {
    const options = ['a', 'b', 'c', 'd'].map((letter) => letter.repeat(200));
    await sender.send({
      registration: { apnsToken, environment: 'sandbox' },
      notification: {
        ...rich,
        image: `https://artifacts.example.com/t/${'i'.repeat(3600)}.png`,
        answer: { questionId: 'question-1', options },
      },
    });

    const payload = sandbox.sent[0]?.buildApnsOptions();
    expect(Buffer.byteLength(JSON.stringify(payload))).toBeLessThanOrEqual(
      apnsPayloadByteLimit,
    );
    expect(payload).not.toHaveProperty('image');
    expect(payload).toMatchObject({
      itemId: 'item-1',
      questionId: 'question-1',
      url: notification.url,
    });
  });
});

describe('ClientApnsSender.fromSettings', () => {
  it('points each environment at its own APNs host', () => {
    const built = ClientApnsSender.fromSettings({
      keyId: ApnsEnvironmentValues.KEY_ID,
      teamId: ApnsEnvironmentValues.TEAM_ID,
      bundleId: ApnsEnvironmentValues.BUNDLE_ID,
      privateKey: ApnsEnvironmentValues.PRIVATE_KEY,
    });

    expect(built['clients'].sandbox).toMatchObject({
      host: 'api.sandbox.push.apple.com',
    });
    expect(built['clients'].production).toMatchObject({
      host: 'api.push.apple.com',
    });
  });
});

describe('ClientApnsSender clear', () => {
  it('sends a silent background push carrying the ids to clear', async () => {
    const outcome = await sender.clear({
      registration: { apnsToken, environment: 'sandbox' },
      collapseIds: ['item-1', 'question-1'],
    });

    expect(outcome).toBe('delivered');
    const [sent] = sandbox.sent;
    expect(sent?.pushType).toBe('background');
    expect(sent?.priority).toBe(5);
    expect(sent?.options.expiration).toBe(0);
    expect(sent?.options.topic).toBe(bundleId);
    expect(sent?.buildApnsOptions()).toEqual({
      aps: { 'content-available': 1 },
      clear: ['item-1', 'question-1'],
    });
  });

  it('sends through the host the token came from', async () => {
    await sender.clear({
      registration: { apnsToken, environment: 'production' },
      collapseIds: ['item-1'],
    });

    expect(production.sent).toHaveLength(1);
    expect(sandbox.sent).toHaveLength(0);
  });

  it('answers gone, refused and a failure to try again as a send does', async () => {
    sandbox.failure = RefusedApnsErrors.with(410, 'Unregistered');
    await expect(
      sender.clear({
        registration: { apnsToken, environment: 'sandbox' },
        collapseIds: ['item-1'],
      }),
    ).resolves.toBe('gone');

    sandbox.failure = RefusedApnsErrors.with(400, 'BadTopic');
    await expect(
      sender.clear({
        registration: { apnsToken, environment: 'sandbox' },
        collapseIds: ['item-1'],
      }),
    ).resolves.toBe('refused');

    sandbox.failure = RefusedApnsErrors.with(503, 'ServiceUnavailable');
    await expect(
      sender.clear({
        registration: { apnsToken, environment: 'sandbox' },
        collapseIds: ['item-1'],
      }),
    ).rejects.toBeInstanceOf(PushDeliveryFailedError);
  });
});
