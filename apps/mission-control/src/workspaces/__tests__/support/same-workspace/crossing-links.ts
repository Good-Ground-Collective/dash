import { TwoWorkspaces } from '#src/workspaces/__tests__/support/same-workspace/two-workspaces.ts';

/** One column made to name a row of the other workspace, and how to take that back. */
export interface CrossingLink {
  /** The table and column, as the upgrade names them when it refuses the row. */
  readonly column: string;
  readonly cross: string;
  readonly undo: string;
}

const { OWN: own, OTHER: other } = TwoWorkspaces;
const added = 'a0000000-0000-4000-8000-000000000001';

/** One link of each kind that must stay inside a workspace. */
export class CrossingLinks {
  static readonly ALL: readonly CrossingLink[] = [
    CrossingLinks.changed('task', 'service_profile_id', own.task, other.bench),
    CrossingLinks.changed(
      'task',
      'agent_profile_id',
      own.task,
      other.agentProfile,
    ),
    CrossingLinks.changed('task', 'parent_task_id', own.task, other.task),
    CrossingLinks.changed('mission_note', 'reported_by', own.note, other.bench),
    CrossingLinks.changed('mission_note', 'replaced_by', own.note, other.note),
    CrossingLinks.changed(
      'agent_question',
      'needs_you_item_id',
      own.question,
      other.item,
    ),
    {
      column: 'task_settings.default_bench_id',
      cross: `insert into task_settings (owner_user_id, workspace_id, default_bench_id) values ('${own.bench}', '${own.workspace}', '${other.bench}')`,
      undo: 'delete from task_settings',
    },
    {
      column: 'artifact.service_profile_id',
      cross: `insert into artifact (id, service_profile_id, workspace_id, session_id, title, kind, latest_version) values ('${added}', '${other.bench}', '${own.workspace}', 'session', 'A page', 'html', 1)`,
      undo: `delete from artifact where id = '${added}'`,
    },
    {
      column: 'mission_status.reported_by',
      cross: `insert into mission_status (workspace_id, reported_by, scope_kind, scope_id, session_id, harness, message, emitted_at) values ('${own.workspace}', '${other.bench}', 'epic', 'E', 'session', 'claude-code', '{}', now())`,
      undo: 'delete from mission_status',
    },
    {
      column: 'github_pull_review_submission.connection_id',
      cross: `insert into github_pull_review_submission (user_id, workspace_id, idempotency_key, pull_request_node_id, connection_id, connection_kind, repository, number, event, commit_id, posted_as) values ('${own.bench}', '${own.workspace}', '${added}', 'PR', '${other.connection}', 'guest', 'team/app', 1, 'COMMENT', 'abc', 'ada')`,
      undo: 'delete from github_pull_review_submission',
    },
    {
      column: 'jira_site_webhook.registered_by',
      cross: `insert into jira_site_webhook (id, workspace_id, site, sealed_secret, registered_by) values ('${added}', '${own.workspace}', 'team', 'sealed', '${other.connection}')`,
      undo: 'delete from jira_site_webhook',
    },
    {
      column: 'agent_profile_bench.bench_id',
      cross: `insert into agent_profile_bench (agent_profile_id, bench_id) values ('${own.agentProfile}', '${other.bench}')`,
      undo: 'delete from agent_profile_bench',
    },
    {
      column: 'artifact_question.question_id',
      cross: `insert into artifact_question (artifact_id, question_id) values ('${own.artifact}', '${other.question}')`,
      undo: 'delete from artifact_question',
    },
  ];

  /** A link a stored row already has a column for, emptied again to take it back. */
  private static changed(
    table: string,
    column: string,
    id: string,
    value: string,
  ): CrossingLink {
    return {
      column: `${table}.${column}`,
      cross: `update ${table} set ${column} = '${value}' where id = '${id}'`,
      undo: `update ${table} set ${column} = null where id = '${id}'`,
    };
  }
}
