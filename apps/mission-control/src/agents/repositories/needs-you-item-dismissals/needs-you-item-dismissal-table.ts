import { pgTable, primaryKey, timestamp, uuid } from 'drizzle-orm/pg-core';

import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';

/** One row for each item cleared from a person's Needs you without it being answered, whether they cleared it or a colleague did for the agent's owner. The item stays open for the agent; the person's listing leaves it out, on every device. The row hangs off the person and the item, and goes with either. A later request from the same session is a new item and is not affected. */
export const needsYouItemDismissalTable = pgTable(
  'needs_you_item_dismissal',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id')
      .notNull()
      .references(() => needsYouItemTable.id, { onDelete: 'cascade' }),
    dismissedAt: timestamp('dismissed_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.itemId] })],
);
