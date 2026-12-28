import type { tableScopes } from '#src/workspaces/definitions/table-scopes/table-scopes.ts';

/**
 * The scoped tables whose request work runs in `database.inWorkspace`, so row-level security
 * holds them to the workspace. A module's tables join when its repositories switch over.
 */
export const requestScopedTables = [
  'objective_activity',
  'objective_detail',
  'objective_epic',
  'objective_initiative',
  'objective_overlay',
  'objective_overlay_orphan',
  'objective_placement',
  'objective_sync',
  'objective_ticket',
  'objective_ticket_dependency',
  'tracker_mapping',
  'tracker_mapping_priority_value',
  'tracker_mapping_seen_value',
  'tracker_mapping_stage_value',
] as const satisfies readonly (keyof typeof tableScopes)[];

export type RequestScopedTable = (typeof requestScopedTables)[number];
