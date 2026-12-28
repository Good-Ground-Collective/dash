import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import {
  TwoWorkspaces,
  type WorkspaceRows,
} from '#src/workspaces/__tests__/support/same-workspace/two-workspaces.ts';
import type { requestScopedTables } from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';

/** How one request-scoped table says whose a row is, and what seeds a workspace's row. */
export interface RequestScopedTableRows {
  /** The column whose value tells the two workspaces' rows apart. */
  readonly column: string;
  ownerOf(rows: WorkspaceRows): string;
  /** `null` when `TwoWorkspaces` already stores a row of the table. */
  insert(rows: WorkspaceRows): string | null;
}

export const requestScopedTableRows = {
  agent_session: {
    column: 'workspace_id',
    ownerOf: (rows) => rows.workspace,
    insert: ({ workspace, bench }) =>
      `insert into agent_session (reported_by, session_id, workspace_id, reporter_name, harness, status, highest_seq, reported_at) values ('${bench}', 'session', '${workspace}', 'bench', 'claude-code', 'working', 1, now())`,
  },
  agent_heartbeat: {
    column: 'workspace_id',
    ownerOf: (rows) => rows.workspace,
    insert: ({ workspace, bench }) =>
      `insert into agent_heartbeat (reported_by, session_id, seq, workspace_id, reporter_name, harness, status, emitted_at) values ('${bench}', 'session', 1, '${workspace}', 'bench', 'claude-code', 'working', now())`,
  },
  agent_session_usage: {
    column: 'workspace_id',
    ownerOf: (rows) => rows.workspace,
    insert: ({ workspace, bench }) =>
      `insert into agent_session_usage (reported_by, session_id, workspace_id, measure, model, series, start_time_unix_nano, time_unix_nano, value) values ('${bench}', 'session', '${workspace}', 'input_tokens', 'model', 'series', '1', '2', 3)`,
  },
  needs_you_item: {
    column: 'workspace_id',
    ownerOf: (rows) => rows.workspace,
    insert: () => null,
  },
  agent_question: {
    column: 'reported_by',
    ownerOf: (rows) => rows.bench,
    insert: () => null,
  },
} satisfies Record<
  (typeof requestScopedTables)[number],
  RequestScopedTableRows
>;

/** Two workspaces, each with a row in every request-scoped table, stored by the owner. */
export class SeededRequestScopedRows {
  static async seed(database: PostgresDatabase): Promise<void> {
    await TwoWorkspaces.store(database);
    for (const rows of [TwoWorkspaces.OWN, TwoWorkspaces.OTHER]) {
      for (const table of Object.values<RequestScopedTableRows>(
        requestScopedTableRows,
      )) {
        const statement = table.insert(rows);
        if (statement !== null) {
          await database.system.execute(statement);
        }
      }
    }
  }
}
