import { beforeEach } from 'vitest';

import { SessionOptionCases } from '#src/tasks/__tests__/support/cases/session-options/session-option-cases.ts';
import { SessionOptionFallbackCases } from '#src/tasks/__tests__/support/cases/session-options/session-option-fallback-cases.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_task_session_options',
  cases: (world) => {
    beforeEach(() => world().claudeTokens.holdOwnTokens());
    SessionOptionCases.define(world);
    SessionOptionFallbackCases.define(world);
  },
});
