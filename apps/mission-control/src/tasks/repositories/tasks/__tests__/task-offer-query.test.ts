import { TaskOfferCases } from '#src/tasks/__tests__/support/cases/bench-slots/task-offer-cases.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_task_offers',
  cases: (world) => TaskOfferCases.define(world),
});
