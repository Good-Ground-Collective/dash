import { RetentionCases } from '#src/tasks/__tests__/support/cases/retention-cases.ts';
import { ThreadCases } from '#src/tasks/__tests__/support/cases/thread-cases.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_research_threads',
  cases: (world) => {
    ThreadCases.define(world);
    RetentionCases.define(world);
  },
});
