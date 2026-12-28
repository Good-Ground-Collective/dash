import { bigint, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { AgentProfileRowPolicies } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-row-policies.ts';

/**
 * The GitHub App an agent profile acts as on GitHub, at most one each. The private key is stored only sealed. `broken_at` says when the App first stopped working, because GitHub refused it or its sealed key no longer opened, and only connecting it again clears it. Removing the profile removes the row.
 */
export const agentGithubAppTable = pgTable(
  'agent_github_app',
  {
    agentProfileId: uuid('agent_profile_id')
      .primaryKey()
      .references(() => agentProfileTable.id, { onDelete: 'cascade' }),
    appId: text('app_id').notNull(),
    slug: text('slug').notNull(),
    installationId: text('installation_id').notNull(),
    sealedPrivateKey: text('sealed_private_key').notNull(),
    botLogin: text('bot_login').notNull(),
    botUserId: bigint('bot_user_id', { mode: 'number' }),
    checkedAt: timestamp('checked_at', { withTimezone: true }).notNull(),
    brokenAt: timestamp('broken_at', { withTimezone: true }),
    brokenReason: text('broken_reason'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    AgentProfileRowPolicies.agentProfileRowPolicy(
      'agent_github_app_workspace',
      table.agentProfileId,
    ),
  ],
).enableRLS();
