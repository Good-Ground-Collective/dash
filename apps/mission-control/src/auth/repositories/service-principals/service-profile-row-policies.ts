import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';

/** The row-level security policy of what belongs to a service account. */
export class ServiceProfileRowPolicies {
  static serviceProfileRowPolicy(
    name: string,
    principalId: AnyPgColumn,
    alsoRequire?: SQL,
  ) {
    return RowPolicies.inheritedRowPolicy(name, {
      through: principalId,
      parent: serviceProfileTable,
      parentKey: serviceProfileTable.principalId,
      alsoRequire,
    });
  }
}
