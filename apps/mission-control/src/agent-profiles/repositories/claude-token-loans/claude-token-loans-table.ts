import { sql } from 'drizzle-orm';
import {
  boolean,
  foreignKey,
  pgTable,
  primaryKey,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { AgentProfileRowPolicies } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-row-policies.ts';

/**
 * The Claude tokens lent to each agent profile, one row each, with at most one pinned per profile and lender. `lender_user_id` repeats the token's owner so the database can enforce that. Removing the token, the lender or the profile removes the row.
 */
export const claudeTokenLoanTable = pgTable(
  'claude_token_loan',
  {
    claudeTokenId: uuid('claude_token_id').notNull(),
    lenderUserId: uuid('lender_user_id')
      .notNull()
      .references(() => userTable.id, { onDelete: 'cascade' }),
    agentProfileId: uuid('agent_profile_id')
      .notNull()
      .references(() => agentProfileTable.id, { onDelete: 'cascade' }),
    pinned: boolean('pinned').notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.claudeTokenId, table.agentProfileId] }),
    foreignKey({
      name: 'claude_token_loan_token_lender_fk',
      columns: [table.claudeTokenId, table.lenderUserId],
      foreignColumns: [claudeTokenTable.id, claudeTokenTable.ownerUserId],
    }).onDelete('cascade'),
    uniqueIndex('claude_token_loan_lender_pinned_unique')
      .on(table.agentProfileId, table.lenderUserId)
      .where(sql`${table.pinned}`),
    AgentProfileRowPolicies.agentProfileRowPolicy(
      'claude_token_loan_workspace',
      table.agentProfileId,
    ),
  ],
).enableRLS();
