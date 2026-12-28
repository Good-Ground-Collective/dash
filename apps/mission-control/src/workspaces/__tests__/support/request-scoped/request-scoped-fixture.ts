import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { WorkspaceRows } from '#src/workspaces/__tests__/support/same-workspace/two-workspaces.ts';

/**
 * The column each kind of owner is named by, and the row of `WorkspaceRows` it holds. An artifact
 * version is seeded under its artifact's id, so a render names it with that id.
 */
export const requestScopedOwners = {
  workspace: { column: 'workspace_id', row: 'workspace' },
  connection: { column: 'connection_id', row: 'connection' },
  artifact: { column: 'artifact_id', row: 'artifact' },
  version: { column: 'version_id', row: 'artifact' },
  bench: { column: 'service_profile_id', row: 'bench' },
  benchPrincipal: { column: 'principal_id', row: 'bench' },
  apiKeyReference: { column: 'reference_id', row: 'bench' },
  agentProfile: { column: 'agent_profile_id', row: 'agentProfile' },
  mention: { column: 'mention_id', row: 'mention' },
  mapping: { column: 'mapping_id', row: 'mapping' },
  reporter: { column: 'reported_by', row: 'bench' },
  task: { column: 'task_id', row: 'task' },
  settingsBench: { column: 'bench_id', row: 'bench' },
} as const satisfies Record<
  string,
  { column: string; row: keyof WorkspaceRows }
>;

/** How one request-scoped table is filled for the isolation test. */
export interface RequestScopedFixture {
  /** What a row names to belong to its workspace: the workspace itself, or a parent row. */
  readonly ownedBy: keyof typeof requestScopedOwners;
  /** Stores one row belonging to `rows`. */
  seed(executor: DatabaseExecutor, rows: WorkspaceRows): Promise<object>;
}
