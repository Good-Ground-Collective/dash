import { z } from 'zod';

import type { PushTarget } from '#src/push/contracts/push-target.ts';
import type { ApnsRegistrationRepository } from '#src/push/repositories/apns-registrations/apns-registration-repository.ts';
import type { PushSubscriptionRepository } from '#src/push/repositories/push-subscriptions/push-subscription-repository.ts';

const deliveryTargetListerPropsSchema = z.object({
  subscriptions: z.custom<PushSubscriptionRepository>(),
  apnsRegistrations: z.custom<ApnsRegistrationRepository>(),
  deliverableKinds: z.object({
    webpush: z.boolean(),
    apns: z.boolean(),
  }),
});

/** Where a person's notifications go: their browsers, then their iPhones, for the kinds this Dash can send. */
export interface DeliveryTargetLister {
  /** Web Push targets first, then APNs targets, each oldest first. A kind with no sender is left out. */
  listForUser(props: { userId: string }): Promise<PushTarget[]>;
}

/** Resolves a person's delivery targets from the stored browser subscriptions and APNs registrations. */
export class RepositoryDeliveryTargetLister implements DeliveryTargetLister {
  private readonly subscriptions: PushSubscriptionRepository;
  private readonly apnsRegistrations: ApnsRegistrationRepository;
  private readonly deliverableKinds: z.output<
    typeof deliveryTargetListerPropsSchema
  >['deliverableKinds'];

  constructor(props: z.input<typeof deliveryTargetListerPropsSchema>) {
    const parsed = deliveryTargetListerPropsSchema.parse(props);
    this.subscriptions = parsed.subscriptions;
    this.apnsRegistrations = parsed.apnsRegistrations;
    this.deliverableKinds = parsed.deliverableKinds;
  }

  async listForUser(props: { userId: string }): Promise<PushTarget[]> {
    const webPush = this.deliverableKinds.webpush
      ? await this.subscriptions.listForUser(props)
      : [];
    const apns = this.deliverableKinds.apns
      ? (await this.apnsRegistrations.listForUser(props)).map((target) => ({
          kind: 'apns' as const,
          ...target,
        }))
      : [];
    return [...webPush, ...apns];
  }
}
