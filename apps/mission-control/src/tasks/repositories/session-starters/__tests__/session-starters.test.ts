import { SessionStarterCases } from '#src/tasks/__tests__/support/cases/session-starters/session-starter-cases.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_session_starters',
  cases: (world) => SessionStarterCases.define(world),
});
