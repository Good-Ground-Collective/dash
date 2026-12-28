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
  'artifact',
  'artifact_version',
  'artifact_comment',
  'artifact_question',
  'artifact_render',
  'artifact_object',
  'agent_session',
  'agent_heartbeat',
  'agent_session_usage',
  'needs_you_item',
  'agent_question',
] as const satisfies readonly (keyof typeof tableScopes)[];
