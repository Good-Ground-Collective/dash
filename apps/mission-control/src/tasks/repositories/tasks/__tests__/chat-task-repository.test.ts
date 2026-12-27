import { beforeEach } from 'vitest';

import { MissionHostCases } from '#src/tasks/__tests__/support/cases/mission-run-control/mission-host-cases.ts';
import { MissionLapseCases } from '#src/tasks/__tests__/support/cases/mission-run-control/mission-lapse-cases.ts';
import { ChatTaskCases } from '#src/tasks/__tests__/support/cases/chat-task-cases.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_chat_tasks',
  cases: (world) => {
    beforeEach(() => world().claudeTokens.holdOwnTokens());
    ChatTaskCases.define(world);
    MissionLapseCases.run(world);
    MissionHostCases.run(world);
  },
});
