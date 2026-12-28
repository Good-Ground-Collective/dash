import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';

/** The row-level security policy of what belongs to an agent profile. */
export class AgentProfileRowPolicies {
  static agentProfileRowPolicy(
    name: string,
    agentProfileId: AnyPgColumn,
    alsoRequire?: SQL,
  ) {
    return RowPolicies.inheritedRowPolicy(name, {
      through: agentProfileId,
      parent: agentProfileTable,
      parentKey: agentProfileTable.id,
      alsoRequire,
    });
  }
}
