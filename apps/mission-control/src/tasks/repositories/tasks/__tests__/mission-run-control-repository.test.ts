import { beforeEach } from 'vitest';

import { MissionRunClaimCases } from '#src/tasks/__tests__/support/cases/mission-run-control/mission-run-claim-cases.ts';
import { MissionRunControlCases } from '#src/tasks/__tests__/support/cases/mission-run-control/mission-run-control-cases.ts';
import { MissionRunReleaseCases } from '#src/tasks/__tests__/support/cases/mission-run-control/mission-run-release-cases.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_mission_run_controls',
  cases: (world) => {
    beforeEach(() => world().claudeTokens.holdOwnTokens());
    MissionRunControlCases.run(world);
    MissionRunClaimCases.run(world);
    MissionRunReleaseCases.run(world);
  },
});
