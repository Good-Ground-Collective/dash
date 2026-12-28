import type { tableScopes } from '#src/workspaces/definitions/table-scopes/table-scopes.ts';

/** The tables that requests read and write under row-level security, inside `inWorkspace`. */
export const requestScopedTables = [
  'task',
  'artifact',
  'artifact_version',
  'artifact_comment',
  'artifact_question',
  'artifact_render',
  'artifact_object',
] as const satisfies readonly (keyof typeof tableScopes)[];
