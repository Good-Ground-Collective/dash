import { taskTranscriptEntryTable } from '#src/tasks/repositories/task-transcript/task-transcript-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const taskTranscriptEntryFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(taskTranscriptEntryTable).values({
      workspaceId: rows.workspace,
      taskId: rows.task,
      seq: 1,
      role: 'agent',
      text: 'Looking.',
    }),
};
