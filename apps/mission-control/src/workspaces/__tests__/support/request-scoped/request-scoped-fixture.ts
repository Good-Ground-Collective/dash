import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { WorkspaceRows } from '#src/workspaces/__tests__/support/same-workspace/two-workspaces.ts';

/** How one request-scoped table is filled for the isolation test. */
export interface RequestScopedFixture {
  /** Whether a row names its workspace itself, or through its connection. */
  readonly ownedBy: 'workspace' | 'connection';
  /** Stores one row belonging to `rows`. */
  seed(executor: DatabaseExecutor, rows: WorkspaceRows): Promise<object>;
}
