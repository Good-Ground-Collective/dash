import { sql } from 'drizzle-orm';
import {
  boolean,
  pgTable,
  primaryKey,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';

/**
 * The Claude tokens lent to each agent profile, one row each, with at most one pinned per profile. Removing the token or the profile removes the row.
 */
export const claudeTokenLoanTable = pgTable(
  'claude_token_loan',
  {
    claudeTokenId: uuid('claude_token_id')
      .notNull()
      .references(() => claudeTokenTable.id, { onDelete: 'cascade' }),
    agentProfileId: uuid('agent_profile_id')
      .notNull()
      .references(() => agentProfileTable.id, { onDelete: 'cascade' }),
    pinned: boolean('pinned').notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.claudeTokenId, table.agentProfileId] }),
    uniqueIndex('claude_token_loan_pinned_unique')
      .on(table.agentProfileId)
      .where(sql`${table.pinned}`),
  ],
);
