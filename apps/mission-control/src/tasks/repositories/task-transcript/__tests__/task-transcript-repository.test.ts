import { TranscriptCases } from '#src/tasks/__tests__/support/cases/transcript-cases.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_task_transcript',
  cases: (world) => {
    TranscriptCases.define(world);
  },
});
