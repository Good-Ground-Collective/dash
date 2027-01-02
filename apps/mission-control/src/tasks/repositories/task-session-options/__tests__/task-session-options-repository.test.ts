import { SessionOptionCases } from '#src/tasks/__tests__/support/cases/session-options/session-option-cases.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_task_session_options',
  cases: (world) => {
    SessionOptionCases.define(world);
  },
});
