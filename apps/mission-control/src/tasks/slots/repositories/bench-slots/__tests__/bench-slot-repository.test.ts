import { beforeEach } from 'vitest';

import { BenchSlotCases } from '#src/tasks/__tests__/support/cases/bench-slots/bench-slot-cases.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_task_bench_slots',
  cases: (world) => {
    beforeEach(() => world().claudeTokens.holdOwnTokens());
    BenchSlotCases.define(world);
  },
});
