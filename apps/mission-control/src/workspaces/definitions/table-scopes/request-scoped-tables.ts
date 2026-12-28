import type { tableScopes } from '#src/workspaces/definitions/table-scopes/table-scopes.ts';

/**
 * The tables whose requests run under row-level security, because the repositories that serve
 * them work inside `database.inWorkspace`. A module adds its tables here when it switches over.
 */
export const requestScopedTables = [
  'task',

  'github_assignment',
  'github_check',
  'github_check_rollup',
  'github_connection_review_bots',
  'github_issue',
  'github_pull_request',
  'github_pull_review_submission',
  'github_release',
  'github_repo',
  'github_review_bot_review',
  'github_review_request',
  'github_sync',
  'github_sync_request',
  'github_workflow_run',
  'major_break_decision',
  'ticket_link_rule',
] as const satisfies readonly (keyof typeof tableScopes)[];

export type RequestScopedTable = (typeof requestScopedTables)[number];
