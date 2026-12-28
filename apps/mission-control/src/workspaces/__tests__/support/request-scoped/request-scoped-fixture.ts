import type {
  PgInsertValue,
  PgTable,
  PgUpdateSetSource,
} from 'drizzle-orm/pg-core';

/** One workspace of the two, and the rows its fixtures hang from. */
export interface RequestScopedWorkspace {
  readonly workspaceId: string;
  readonly userId: string;
  readonly connectionId: string;
  readonly threadId: string;
}

/** How one table gets a row in a workspace, and a change that would show on it. */
export interface RequestScopedFixture {
  readonly table: PgTable;
  row(workspace: RequestScopedWorkspace): PgInsertValue<PgTable>;
  readonly change: PgUpdateSetSource<PgTable>;
}
