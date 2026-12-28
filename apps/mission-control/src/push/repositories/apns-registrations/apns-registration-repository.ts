import { and, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type { ApnsEnvironment } from '#src/push/definitions/apns-environments/apns-environments.ts';
import { apnsRegistrationTable } from '#src/push/repositories/apns-registrations/apns-registrations-table.ts';

const repositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** A stored registration as delivery uses it. */
export interface ApnsTarget {
  id: string;
  apnsToken: string;
  environment: ApnsEnvironment;
}

export interface ApnsRegistrationRepository {
  /** Stores the device's APNs token. A device keeps one row and takes the new token and environment. A token another device held moves to this one. Registrations of one token run one at a time, so two devices claiming it cannot collide on its unique index. */
  save(props: {
    deviceTokenId: string;
    userId: string;
    apnsToken: string;
    environment: ApnsEnvironment;
  }): Promise<void>;
  /** Deletes the device's registration. A device with none is left alone. */
  deleteForDevice(props: { deviceTokenId: string }): Promise<void>;
  /** Deletes the registration only while it still holds the token Apple reported gone, so a device that has since registered a new token keeps it. */
  deleteGone(props: { id: string; apnsToken: string }): Promise<void>;
  /** The person's registrations, oldest first. */
  listForUser(props: { userId: string }): Promise<ApnsTarget[]>;
}

export class DrizzleApnsRegistrationRepository implements ApnsRegistrationRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof repositoryPropsSchema>) {
    this.database = repositoryPropsSchema.parse(props).database;
  }

  async save(props: {
    deviceTokenId: string;
    userId: string;
    apnsToken: string;
    environment: ApnsEnvironment;
  }): Promise<void> {
    await this.database.system.transaction(async (transaction) => {
      await transaction.execute(
        sql`select pg_advisory_xact_lock(hashtext(${props.apnsToken}))`,
      );
      await transaction
        .delete(apnsRegistrationTable)
        .where(
          and(
            eq(apnsRegistrationTable.apnsToken, props.apnsToken),
            ne(apnsRegistrationTable.deviceTokenId, props.deviceTokenId),
          ),
        );
      await transaction
        .insert(apnsRegistrationTable)
        .values(props)
        .onConflictDoUpdate({
          target: apnsRegistrationTable.deviceTokenId,
          set: {
            userId: props.userId,
            apnsToken: props.apnsToken,
            environment: props.environment,
          },
        });
    });
  }

  async deleteForDevice(props: { deviceTokenId: string }): Promise<void> {
    await this.database.system
      .delete(apnsRegistrationTable)
      .where(eq(apnsRegistrationTable.deviceTokenId, props.deviceTokenId));
  }

  async deleteGone(props: { id: string; apnsToken: string }): Promise<void> {
    await this.database.system
      .delete(apnsRegistrationTable)
      .where(
        and(
          eq(apnsRegistrationTable.id, props.id),
          eq(apnsRegistrationTable.apnsToken, props.apnsToken),
        ),
      );
  }

  async listForUser(props: { userId: string }): Promise<ApnsTarget[]> {
    return this.database.system
      .select({
        id: apnsRegistrationTable.id,
        apnsToken: apnsRegistrationTable.apnsToken,
        environment: apnsRegistrationTable.environment,
      })
      .from(apnsRegistrationTable)
      .where(eq(apnsRegistrationTable.userId, props.userId))
      .orderBy(apnsRegistrationTable.createdAt, apnsRegistrationTable.id);
  }
}
