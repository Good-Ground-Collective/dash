import type { tableScopes } from '#src/workspaces/definitions/table-scopes/table-scopes.ts';

/** The tables whose requests run as the restricted role, so row-level security limits them. */
export const requestScopedTables = [
  'task',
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
