import type { tableScopes } from '#src/workspaces/definitions/table-scopes/table-scopes.ts';

/** The tables whose repositories run requests under row-level security. */
export const requestScopedTables = [
  'task',
  'connection',
  'install_request',
  'connection_github_guest_credential',
  'connection_jira_credential',
  'connection_github_project_follow',
  'connection_jira_follow',
  'connection_projects_token',
  'connection_rate_limit_pause',
  'connection_repository',
  'jira_site_webhook',
  'agent_profile',
  'agent_profile_bench',
  'agent_github_app',
  'claude_token_loan',
  'bench_config',
  'bench_state',
  'bench_command',
  'bench_metric_sample',
  'bench_metric_rollup',
  'mention',
  'mention_verdict',
  'mention_sync',
] as const satisfies readonly (keyof typeof tableScopes)[];
