import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { WorkspaceRows } from '#src/workspaces/__tests__/support/same-workspace/two-workspaces.ts';

/** How one request-scoped table is filled for the isolation test. */
export interface RequestScopedFixture {
  /**
   * Which of the workspace's rows a row names it through, or `workspace` when it names it itself.
   */
  readonly ownedBy: keyof WorkspaceRows;
  /** The column that names it, when it is not `<ownedBy>_id`. */
  readonly column?: string;
  /** Stores one row belonging to `rows`. */
  seed(executor: DatabaseExecutor, rows: WorkspaceRows): Promise<object>;
}
