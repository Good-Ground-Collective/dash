import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { WebPushTarget } from '#src/push/contracts/push-target.ts';
import { pushSubscriptionTable } from '#src/push/repositories/push-subscriptions/push-subscriptions-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface PushSubscriptionRepository {
  /** Stores the browser's subscription for the person. A browser that is already stored keeps one row, takes the new keys and belongs to the person from now on. */
  save(props: {
    userId: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }): Promise<void>;
  /** Deletes the person's subscription for the endpoint. Another person's, or none, is left alone. */
  deleteOwn(props: { userId: string; endpoint: string }): Promise<void>;
  /** Deletes the subscription a push service reported gone. */
  deleteById(props: { id: string }): Promise<void>;
  /** The person's subscriptions, oldest first. */
  listForUser(props: { userId: string }): Promise<WebPushTarget[]>;
}

export class DrizzlePushSubscriptionRepository implements PushSubscriptionRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async save(props: {
    userId: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }): Promise<void> {
    await this.database.system
      .insert(pushSubscriptionTable)
      .values(props)
      .onConflictDoUpdate({
        target: pushSubscriptionTable.endpoint,
        set: {
          userId: props.userId,
          p256dh: props.p256dh,
          auth: props.auth,
        },
      });
  }

  async deleteOwn(props: { userId: string; endpoint: string }): Promise<void> {
    await this.database.system
      .delete(pushSubscriptionTable)
      .where(
        and(
          eq(pushSubscriptionTable.userId, props.userId),
          eq(pushSubscriptionTable.endpoint, props.endpoint),
        ),
      );
  }

  async deleteById(props: { id: string }): Promise<void> {
    await this.database.system
      .delete(pushSubscriptionTable)
      .where(eq(pushSubscriptionTable.id, props.id));
  }

  async listForUser(props: { userId: string }): Promise<WebPushTarget[]> {
    return this.database.system
      .select({
        kind: sql<'webpush'>`'webpush'`,
        id: pushSubscriptionTable.id,
        endpoint: pushSubscriptionTable.endpoint,
        p256dh: pushSubscriptionTable.p256dh,
        auth: pushSubscriptionTable.auth,
      })
      .from(pushSubscriptionTable)
      .where(eq(pushSubscriptionTable.userId, props.userId))
      .orderBy(pushSubscriptionTable.createdAt, pushSubscriptionTable.id);
  }
}
