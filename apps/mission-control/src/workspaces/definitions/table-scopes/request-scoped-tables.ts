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
  'research_thread',
  'task_settings',
  'task_transcript_entry',
  'task_chat_message',
  'task_image',
  'task_bench_settings',
  'mission_status',
  'mission_stop',
  'mission_note',
  'mission_note_mark',
  'mission_note_resume',
] as const satisfies readonly (keyof typeof tableScopes)[];
