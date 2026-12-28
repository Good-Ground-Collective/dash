import { sql } from 'drizzle-orm';
import {
  boolean,
  pgTable,
  primaryKey,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { AgentProfileRowPolicies } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-row-policies.ts';

/**
 * The benches an agent profile may run on, one row each, with at most one marked as its default. A bench is its service account. Removing the bench or the profile removes the row, so a profile whose default bench is removed has no default until a member picks one.
 */
export const agentProfileBenchTable = pgTable(
  'agent_profile_bench',
  {
    agentProfileId: uuid('agent_profile_id')
      .notNull()
      .references(() => agentProfileTable.id, { onDelete: 'cascade' }),
    benchId: uuid('bench_id')
      .notNull()
      .references(() => serviceProfileTable.principalId, {
        onDelete: 'cascade',
      }),
    isDefault: boolean('is_default').notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.agentProfileId, table.benchId] }),
    uniqueIndex('agent_profile_bench_default_unique')
      .on(table.agentProfileId)
      .where(sql`${table.isDefault}`),
    AgentProfileRowPolicies.agentProfileRowPolicy(
      'agent_profile_bench_workspace',
      table.agentProfileId,
      RowPolicies.parentInWorkspace({
        through: table.benchId,
        parent: serviceProfileTable,
        parentKey: serviceProfileTable.principalId,
      }),
    ),
  ],
).enableRLS();
