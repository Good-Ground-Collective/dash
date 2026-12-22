import { BenchSettingsCases } from '#src/tasks/__tests__/support/cases/bench-settings-cases.ts';
import { SettingsCases } from '#src/tasks/__tests__/support/cases/settings-cases.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_task_settings',
  cases: (world) => {
    SettingsCases.define(world);
    BenchSettingsCases.define(world);
  },
});
