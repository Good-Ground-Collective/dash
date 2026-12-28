import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';

/** The row-level security policy of what is read through a connection. */
export class ConnectionRowPolicies {
  static connectionRowPolicy(name: string, connectionId: AnyPgColumn) {
    return RowPolicies.inheritedRowPolicy(name, {
      through: connectionId,
      parent: connectionTable,
      parentKey: connectionTable.id,
    });
  }
}
