import { objectiveScopedRows } from '#src/workspaces/__tests__/support/request-scoped-rows/objective-scoped-rows.ts';
import type { ScopedTableRows } from '#src/workspaces/__tests__/support/request-scoped-rows/scoped-table-rows.ts';
import { trackerMappingScopedRows } from '#src/workspaces/__tests__/support/request-scoped-rows/tracker-mapping-scoped-rows.ts';
import type { RequestScopedTable } from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';

/**
 * The rows of every request-scoped table, so a table that joins the list without them fails to
 * compile.
 */
export const requestScopedRows = {
  ...objectiveScopedRows,
  ...trackerMappingScopedRows,
} satisfies Record<RequestScopedTable, ScopedTableRows>;
