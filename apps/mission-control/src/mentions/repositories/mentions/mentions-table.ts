import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';

/**
 * Text on GitHub or Jira that names a person and got past the noise rules, kept as written
 * until something decides whether it asks them a question. A mention is stored once per
 * person and provider id, so reading the same comment from a webhook and from a search keeps
 * one row. `connection_id` is the connection it was read through, and the row goes with it.
 * An edit overwrites the text and clears `classified_at`, which the classifier sets once it
 * has judged the text, so the new words are judged again.
 */
export const mentionTable = pgTable(
  'mention',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    connectionId: uuid('connection_id').references(() => connectionTable.id, {
      onDelete: 'cascade',
    }),
    provider: text('provider').notNull(),
    externalId: text('external_id').notNull(),
    url: text('url').notNull(),
    kind: text('kind', {
      enum: ['description', 'comment', 'review', 'review-request'],
    }).notNull(),
    authorHandle: text('author_handle').notNull(),
    authorName: text('author_name').notNull(),
    authorAccountType: text('author_account_type'),
    text: text('text').notNull(),
    subject: text('subject').notNull(),
    mentionedAt: timestamp('mentioned_at', { withTimezone: true }).notNull(),
    collectedAt: timestamp('collected_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    classifiedAt: timestamp('classified_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('mention_user_provider_external_id_idx').on(
      table.userId,
      table.provider,
      table.externalId,
    ),
    index('mention_user_mentioned_at_idx').on(table.userId, table.mentionedAt),
  ],
);
