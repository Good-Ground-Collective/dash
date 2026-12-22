import { z } from 'zod';

import type { PushTarget } from '#src/push/contracts/push-subscription.ts';
import type { ApnsRegistrationRepository } from '#src/push/repositories/apns-registrations/apns-registration-repository.ts';
import type { PushSubscriptionRepository } from '#src/push/repositories/push-subscriptions/push-subscription-repository.ts';

const pushTargetsPropsSchema = z.object({
  subscriptions: z.custom<PushSubscriptionRepository>(),
  apnsRegistrations: z.custom<ApnsRegistrationRepository>(),
  senders: z.object({
    webpush: z.boolean(),
    apns: z.boolean(),
  }),
});

/** Where a person's notifications go: their browsers, then their iPhones, for the kinds this Dash can send. */
export interface PushTargets {
  /** Web Push targets first, then APNs targets, each oldest first. A kind with no sender is left out. */
  listForUser(props: { userId: string }): Promise<PushTarget[]>;
}

/** Resolves a person's push targets from the stored browser subscriptions and APNs registrations. */
export class RepositoryPushTargets implements PushTargets {
  private readonly subscriptions: PushSubscriptionRepository;
  private readonly apnsRegistrations: ApnsRegistrationRepository;
  private readonly senders: z.output<typeof pushTargetsPropsSchema>['senders'];

  constructor(props: z.input<typeof pushTargetsPropsSchema>) {
    const parsed = pushTargetsPropsSchema.parse(props);
    this.subscriptions = parsed.subscriptions;
    this.apnsRegistrations = parsed.apnsRegistrations;
    this.senders = parsed.senders;
  }

  /** Web Push targets first, then APNs targets, each oldest first. A kind with no sender is left out. */
  async listForUser(props: { userId: string }): Promise<PushTarget[]> {
    const webPush = this.senders.webpush
      ? await this.subscriptions.listForUser(props)
      : [];
    const apns = this.senders.apns
      ? (await this.apnsRegistrations.listForUser(props)).map((target) => ({
          kind: 'apns' as const,
          ...target,
        }))
      : [];
    return [...webPush, ...apns];
  }
}
