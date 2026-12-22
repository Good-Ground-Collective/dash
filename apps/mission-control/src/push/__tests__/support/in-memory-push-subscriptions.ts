import type { WebPushTarget } from '#src/push/contracts/push-subscription.ts';
import type { PushSubscriptionRepository } from '#src/push/repositories/push-subscriptions/push-subscription-repository.ts';

interface StoredSubscription extends Omit<WebPushTarget, 'kind'> {
  userId: string;
}

/** Push subscriptions in memory, one row per endpoint as the Drizzle repository keeps them. */
export class InMemoryPushSubscriptions implements PushSubscriptionRepository {
  readonly rows: StoredSubscription[] = [];
  private recordsKind = true;

  /** Lists subscriptions without a `kind`, as targets recorded before APNs existed have none. */
  listWithoutKind(): void {
    this.recordsKind = false;
  }

  async save(props: {
    userId: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }): Promise<void> {
    const existing = this.rows.find((row) => row.endpoint === props.endpoint);
    if (existing === undefined) {
      this.rows.push({ id: crypto.randomUUID(), ...props });
      return;
    }
    Object.assign(existing, props);
  }

  async deleteOwn(props: { userId: string; endpoint: string }): Promise<void> {
    const index = this.rows.findIndex(
      (row) => row.userId === props.userId && row.endpoint === props.endpoint,
    );
    if (index >= 0) {
      this.rows.splice(index, 1);
    }
  }

  async deleteById(props: { id: string }): Promise<void> {
    const index = this.rows.findIndex((row) => row.id === props.id);
    if (index >= 0) {
      this.rows.splice(index, 1);
    }
  }

  async listForUser(props: { userId: string }): Promise<WebPushTarget[]> {
    const targets = this.rows
      .filter((row) => row.userId === props.userId)
      .map(({ id, endpoint, p256dh, auth }) => ({
        kind: 'webpush' as const,
        id,
        endpoint,
        p256dh,
        auth,
      }));
    if (this.recordsKind) {
      return targets;
    }
    // SAFETY: a record written before APNs existed has no `kind`, and delivery reads it as Web Push.
    return targets.map(
      ({ id, endpoint, p256dh, auth }) =>
        ({ id, endpoint, p256dh, auth }) as WebPushTarget,
    );
  }

  /** Puts the subscriptions back to listing with a `kind`. */
  listWithKind(): void {
    this.recordsKind = true;
  }

  endpointsOf(userId: string): string[] {
    return this.rows
      .filter((row) => row.userId === userId)
      .map(({ endpoint }) => endpoint);
  }
}
