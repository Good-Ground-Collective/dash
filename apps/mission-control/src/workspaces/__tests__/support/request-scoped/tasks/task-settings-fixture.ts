import { taskSettingsTable } from '#src/tasks/repositories/task-settings/task-settings-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const taskSettingsFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(taskSettingsTable).values({
      ownerUserId: rows.bench,
      workspaceId: rows.workspace,
      defaultBenchId: null,
      updatedAt: new Date('2026-11-26T12:00:00Z'),
    }),
};
