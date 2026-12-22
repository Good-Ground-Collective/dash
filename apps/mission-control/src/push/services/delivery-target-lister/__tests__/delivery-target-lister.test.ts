import { describe, expect, it } from 'vitest';

import { InMemoryApnsRegistrations } from '#src/push/__tests__/support/in-memory-apns-registrations.ts';
import { InMemoryPushSubscriptions } from '#src/push/__tests__/support/in-memory-push-subscriptions.ts';
import { RepositoryDeliveryTargetLister } from '#src/push/services/delivery-target-lister/delivery-target-lister.ts';

const userId = 'ada';
const laptop = 'https://fcm.googleapis.com/fcm/send/send/laptop';
const phone = 'a'.repeat(64);

class RecordedTargets {
  static async of() {
    const subscriptions = new InMemoryPushSubscriptions();
    const apnsRegistrations = new InMemoryApnsRegistrations();
    await apnsRegistrations.save({
      deviceTokenId: crypto.randomUUID(),
      userId,
      apnsToken: phone,
      environment: 'sandbox',
    });
    await subscriptions.save({
      userId,
      endpoint: laptop,
      p256dh: 'p256dh-key',
      auth: 'auth-secret',
    });
    return { subscriptions, apnsRegistrations };
  }
}

describe('Listing the delivery targets of a person', () => {
  it('lists their browsers before their iPhones', async () => {
    const lister = new RepositoryDeliveryTargetLister({
      ...(await RecordedTargets.of()),
      deliverableKinds: { webpush: true, apns: true },
    });

    const targets = await lister.listForUser({ userId });

    expect(targets.map(({ kind }) => kind)).toEqual(['webpush', 'apns']);
  });

  it('never lists APNs targets when APNs cannot be sent', async () => {
    const lister = new RepositoryDeliveryTargetLister({
      ...(await RecordedTargets.of()),
      deliverableKinds: { webpush: true, apns: false },
    });

    const targets = await lister.listForUser({ userId });

    expect(targets.map(({ kind }) => kind)).toEqual(['webpush']);
  });

  it('never lists Web Push targets when Web Push cannot be sent', async () => {
    const lister = new RepositoryDeliveryTargetLister({
      ...(await RecordedTargets.of()),
      deliverableKinds: { webpush: false, apns: true },
    });

    const targets = await lister.listForUser({ userId });

    expect(targets.map(({ kind }) => kind)).toEqual(['apns']);
  });
});
