import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';

import type { ScopedParents } from '#src/workspaces/__tests__/support/request-scoped-rows/seeded-scoped-parents.ts';

/** Column values as a test writes them. */
export type ScopedRowValues = Readonly<
  Record<string, string | number | boolean | Date>
>;

/** How the isolation test writes and tells apart the rows of one request-scoped table. */
export interface ScopedTableRows {
  readonly table: PgTable;
  /** The column that names a row's workspace, or the parent that does. */
  readonly owner: AnyPgColumn;
  /** What `owner` holds in the rows under `parents`. */
  ownerOf(parents: ScopedParents): string;
  row(parents: ScopedParents): ScopedRowValues;
  /** An update that changes a seeded row. */
  readonly change: ScopedRowValues;
}
