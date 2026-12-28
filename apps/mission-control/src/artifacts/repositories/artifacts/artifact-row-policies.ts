import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';

/** The row-level security policy of what belongs to an artifact. */
export class ArtifactRowPolicies {
  static artifactRowPolicy(
    name: string,
    artifactId: AnyPgColumn,
    alsoRequire?: SQL,
  ) {
    return RowPolicies.inheritedRowPolicy(name, {
      through: artifactId,
      parent: artifactTable,
      parentKey: artifactTable.id,
      alsoRequire,
    });
  }
}
