import type { tableScopes } from '#src/workspaces/definitions/table-scopes/table-scopes.ts';

/** The tables whose requests run as the restricted role, so their row-level security applies. */
export const requestScopedTables = [
  'agent_session',
  'agent_heartbeat',
  'agent_session_usage',
  'needs_you_item',
  'agent_question',
] as const satisfies readonly (keyof typeof tableScopes)[];
