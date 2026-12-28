import { taskBenchSettingsTable } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const taskBenchSettingsFixture: RequestScopedFixture = {
  ownedBy: 'settingsBench',
  seed: (executor, rows) =>
    executor.insert(taskBenchSettingsTable).values({
      benchId: rows.bench,
      taskTimeLimitMinutes: 90,
      chatSilenceLimitMinutes: 120,
      chatIdleTimeoutMinutes: 5,
      maxSlots: 1,
    }),
};
