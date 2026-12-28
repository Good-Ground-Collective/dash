import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The rows of one workspace that another row can name. */
export interface WorkspaceRows {
  readonly workspace: string;
  readonly bench: string;
  readonly agentProfile: string;
  readonly task: string;
  readonly artifact: string;
  readonly question: string;
  readonly item: string;
  readonly connection: string;
  readonly note: string;
  /** Reserved for the mention a test stores itself. */
  readonly mention: string;
  readonly mapping: string;
}

/**
 * The founding workspace and another one, each with one row of every kind that a row of the same
 * workspace can name. The rows are stored with SQL, so they also go into a database that has not
 * run every migration.
 */
export class TwoWorkspaces {
  static readonly OWN = TwoWorkspaces.rows('1', foundingWorkspaceId);

  static readonly OTHER = TwoWorkspaces.rows(
    '2',
    '30000000-0000-4000-8000-000000000002',
  );

  static async store(database: PostgresDatabase): Promise<void> {
    for (const rows of [TwoWorkspaces.OWN, TwoWorkspaces.OTHER]) {
      for (const statement of TwoWorkspaces.statements(rows)) {
        await database.system.execute(statement);
      }
    }
  }

  private static rows(set: string, workspace: string): WorkspaceRows {
    const id = (kind: number) =>
      `${kind}0000000-0000-4000-8000-00000000000${set}`;
    return {
      workspace,
      bench: id(1),
      agentProfile: id(2),
      mention: id(3),
      task: id(4),
      artifact: id(5),
      question: id(6),
      item: id(7),
      connection: id(8),
      note: id(9),
      mapping: `a0000000-0000-4000-8000-00000000000${set}`,
    };
  }

  /** The bench's service account also owns the other rows, to keep to one user a workspace. */
  private static statements(rows: WorkspaceRows): string[] {
    const {
      workspace,
      bench,
      agentProfile,
      task,
      artifact,
      question,
      item,
      connection,
      note,
      mapping,
    } = rows;
    return [
      `insert into workspace (id, name) values ('${workspace}', 'A team') on conflict do nothing`,
      `insert into "user" (id, name, email) values ('${bench}', 'Bench', '${bench}@example.com')`,
      `insert into service_profile (principal_id, owner_user_id, workspace_id, bench_id, description) values ('${bench}', '${bench}', '${workspace}', '${bench}', 'A bench')`,
      `insert into agent_profile (id, owner_user_id, workspace_id, name) values ('${agentProfile}', '${bench}', '${workspace}', 'Scout')`,
      `insert into research_thread (id, workspace_id, owner_user_id, title) values ('${task}', '${workspace}', '${bench}', 'A thread')`,
      `insert into task (id, workspace_id, thread_id, origin, owner_user_id, bench_name, kind, question) values ('${task}', '${workspace}', '${task}', 'new', '${bench}', 'bench', 'research', 'Why?')`,
      `insert into artifact (id, service_profile_id, workspace_id, session_id, title, kind, latest_version) values ('${artifact}', '${bench}', '${workspace}', 'session', 'A page', 'html', 1)`,
      `insert into needs_you_item (id, workspace_id, reported_by, session_id) values ('${item}', '${workspace}', '${bench}', 'session')`,
      `insert into agent_question (id, reported_by, session_id, message) values ('${question}', '${bench}', 'session', '{}')`,
      `insert into connection (id, workspace_id, provider, kind, account_external_id, account_login, account_kind, account_url) values ('${connection}', '${workspace}', 'github', 'guest', '${connection}', 'team', 'organization', 'https://example.com')`,
      `insert into mission_note (id, workspace_id, scope_kind, scope_id, kind, fields, author, written_at) values ('${note}', '${workspace}', 'epic', 'E', 'decision', '{}', '{}', now())`,
      `insert into tracker_mapping (id, workspace_id, provider, scope_key) values ('${mapping}', '${workspace}', 'github', 'github:acme')`,
    ];
  }
}
