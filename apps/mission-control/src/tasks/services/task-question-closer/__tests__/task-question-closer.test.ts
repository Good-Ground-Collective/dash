import { describe, expect, it } from 'vitest';

import { InMemoryServicePrincipalRepository } from '#src/auth/__tests__/support/in-memory-service-principals.ts';

import { RecordedSessionQuestions } from '#src/agents/services/session-questions/__tests__/support/recorded-session-questions.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import {
  taskBenchOwners,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQuestionCloser } from '#src/tasks/services/task-question-closer/task-question-closer.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The service accounts of the task tests' benches. */
class BenchAccounts {
  static async paired(): Promise<InMemoryServicePrincipalRepository> {
    const principals = new InMemoryServicePrincipalRepository();
    for (const [id, ownerUserId] of taskBenchOwners) {
      await principals.create({
        id,
        email: `svc-${id}@service.invalid`,
        name: 'A bench',
        ownerUserId,
        workspaceId: foundingWorkspaceId,
        benchId: id,
        agentName: null,
        description: 'A bench',
        hue: 'neutral',
        scopes: ['bench:tasks'],
      });
    }
    return principals;
  }
}

describe('TaskQuestionCloser', () => {
  it("cancels the bench's open questions of the task's session and announces them to the person who paired the bench", async () => {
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

    await new TaskQuestionCloser({
      questions,
      principals: await BenchAccounts.paired(),
    }).ended(task);

    expect(questions.cancelCalls).toEqual([
      {
        principalId: taskIds.deskBench,
        sessionId: 'session-1',
        transaction: null,
        workspaceId: foundingWorkspaceId,
      },
    ]);
    expect(questions.announced).toEqual([
      {
        ownerUserId: taskIds.ada,
        workspaceId: task.workspaceId,
        cancelled: [open],
      },
    ]);
  });

  it('leaves questions alone for a task that never reported a session', async () => {
    const questions = new RecordedSessionQuestions();
    const task = await TaskQueueing.queue(new InMemoryTaskWorld());

    await new TaskQuestionCloser({
      questions,
      principals: await BenchAccounts.paired(),
    }).ended(task);

    expect(questions.cancelCalls).toEqual([]);
    expect(questions.announced).toEqual([]);
  });
});

describe('TaskQuestionCloser on a bench and a task of different people', () => {
  it('tells the bench’s owner of the questions of a task someone else started on it', async () => {
    const questions = new RecordedSessionQuestions();
    const open = {
      questionId: 'question-1',
      sessionId: 'session-1',
      needsYouItemId: 'item-1',
    };
    questions.open.set(`${taskIds.deskBench}/session-1`, [open]);
    const task = {
      ...(await TaskQueueing.queue(new InMemoryTaskWorld(), {
        ownerUserId: taskIds.grace,
      })),
      state: 'cancelled' as const,
      sessionId: 'session-1',
    };

    await new TaskQuestionCloser({
      questions,
      principals: await BenchAccounts.paired(),
    }).ended(task);

    expect(questions.announced).toEqual([
      {
        ownerUserId: taskIds.ada,
        workspaceId: foundingWorkspaceId,
        cancelled: [open],
      },
    ]);
  });

  it('cancels and announces nothing for a bench with no service account', async () => {
    const questions = new RecordedSessionQuestions();
    const task = {
      ...(await TaskQueueing.queue(new InMemoryTaskWorld())),
      state: 'failed' as const,
      sessionId: 'session-1',
    };

    await new TaskQuestionCloser({
      questions,
      principals: new InMemoryServicePrincipalRepository(),
    }).ended(task);

    expect(questions.cancelCalls).toHaveLength(1);
    expect(questions.announced).toEqual([]);
  });
});
