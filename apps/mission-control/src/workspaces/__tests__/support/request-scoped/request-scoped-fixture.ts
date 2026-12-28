import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { WorkspaceRows } from '#src/workspaces/__tests__/support/same-workspace/two-workspaces.ts';

/** How one request-scoped table is filled for the isolation test. */
export interface RequestScopedFixture {
  /** The row of the same workspace that a row names: its workspace itself, or a parent. */
  readonly ownedBy: 'workspace' | 'connection' | 'task' | 'bench';
  /** The column naming that row, when it is not `<ownedBy>_id`. */
  readonly ownerColumn?: string;
  /** Stores one row belonging to `rows`. */
  seed(executor: DatabaseExecutor, rows: WorkspaceRows): Promise<object>;
}
