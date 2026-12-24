import { MissionControlCases } from '#src/tasks/__tests__/support/cases/mission-control/mission-control-cases.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_mission_controls',
  cases: (world) => {
    MissionControlCases.run(world);
  },
});
