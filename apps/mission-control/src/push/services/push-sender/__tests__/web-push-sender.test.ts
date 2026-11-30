import { createECDH, randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';
import { generateVAPIDKeys } from 'web-push';

import { PushDeliveryFailedError } from '#src/push/errors.ts';
import { WebPushSender } from '#src/push/services/push-sender/web-push-sender.ts';

const vapid = generateVAPIDKeys();
const sender = new WebPushSender({
  settings: {
    publicKey: vapid.publicKey,
    privateKey: vapid.privateKey,
    subject: 'https://dash.example.com',
  },
});

class Browser {
  /** What a browser's `PushSubscription` holds: a P-256 public key and a 16-byte secret. */
  static keys() {
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    return {
      p256dh: ecdh.getPublicKey().toString('base64url'),
      auth: randomBytes(16).toString('base64url'),
    };
  }
}

describe('WebPushSender', () => {
  it('signs and encrypts the notification, then fails only on reaching the push service', async () => {
    const target = {
      endpoint: 'https://127.0.0.1:1/send/abc',
      ...Browser.keys(),
    };
    let failure: unknown;

    try {
      await sender.send({
        target,
        notification: {
          title: 'Studio Mac',
          body: 'Ship it?',
          url: 'https://dash.example.com/',
        },
      });
    } catch (error) {
      failure = error;
    }

    expect(failure).toBeInstanceOf(PushDeliveryFailedError);
    expect(failure).toMatchObject({
      pushStatusCode: null,
      cause: { code: 'ECONNREFUSED' },
    });
  });
});
