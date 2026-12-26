import { describe, expect, it } from 'vitest';

import { RecordedSessionQuestions } from '#src/agents/services/session-questions/__tests__/support/recorded-session-questions.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQuestionCloser } from '#src/tasks/services/task-question-closer/task-question-closer.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

describe('TaskQuestionCloser', () => {
  it("cancels the bench's open questions of the task's session and announces them to the owner", async () => {
    const questions = new RecordedSessionQuestions();
    const open = {
      questionId: 'question-1',
      sessionId: 'session-1',
      needsYouItemId: 'item-1',
    };
    questions.open.set(`${taskIds.deskBench}/session-1`, [open]);
    const task = {
      ...(await TaskQueueing.queue(new InMemoryTaskWorld())),
      state: 'failed' as const,
      sessionId: 'session-1',
    };

    await new TaskQuestionCloser({ questions }).ended(task);

    expect(questions.cancelCalls).toEqual([
      {
        principalId: taskIds.deskBench,
        sessionId: 'session-1',
        transaction: null,
      },
    ]);
    expect(questions.announced).toEqual([
      {
        ownerUserId: taskIds.ada,
        workspaceId: foundingWorkspaceId,
        cancelled: [open],
      },
    ]);
  });

  it('leaves questions alone for a task that never reported a session', async () => {
    const questions = new RecordedSessionQuestions();
    const task = await TaskQueueing.queue(new InMemoryTaskWorld());

    await new TaskQuestionCloser({ questions }).ended(task);

    expect(questions.cancelCalls).toEqual([]);
    expect(questions.announced).toEqual([]);
  });
});
