import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';
import { workspaceSettingTable } from '#src/workspaces/repositories/workspace-settings/workspace-settings-table.ts';

export const workspaceSettingFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor
      .insert(workspaceSettingTable)
      .values({ workspaceId: rows.workspace }),
};
