import { OwnershipCases } from '#src/tasks/__tests__/support/cases/ownership-cases.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_task_settings',
  cases: (world) => {
    OwnershipCases.define(world);
  },
});
