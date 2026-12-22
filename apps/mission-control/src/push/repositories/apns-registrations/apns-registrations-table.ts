import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { deviceTokenTable } from '#src/auth/repositories/device-tokens/device-tokens-table.ts';
import { apnsEnvironments } from '#src/push/definitions/apns-environments/apns-environments.ts';

/**
 * One row per signed-in phone that agreed to native push, holding the APNs token Apple knows it
 * by. The row belongs to the phone's device token, so revoking the device drops its registration,
 * and deleting the person drops theirs. An APNs token names one installation, so it is unique
 * across devices: a reinstalled app's token moves to its new device row.
 */
export const apnsRegistrationTable = pgTable(
  'apns_registration',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    deviceTokenId: uuid('device_token_id')
      .notNull()
      .references(() => deviceTokenTable.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    apnsToken: text('apns_token').notNull(),
    environment: text('environment', { enum: apnsEnvironments }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('apns_registration_device_token_id_idx').on(
      table.deviceTokenId,
    ),
    uniqueIndex('apns_registration_apns_token_idx').on(table.apnsToken),
    index('apns_registration_user_id_idx').on(table.userId),
    check(
      'apns_registration_environment_check',
      sql`${table.environment} in ('sandbox', 'production')`,
    ),
    check(
      'apns_registration_apns_token_check',
      sql`${table.apnsToken} ~ '^[0-9a-f]+$'`,
    ),
  ],
);
