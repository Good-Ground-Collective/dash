import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';

let harness: TasksHarness;
let deskId: string;
beforeEach(async () => {
  harness = await TasksHarness.start();
  deskId = await harness.pairBench({ benchId: 'desk' });
});
afterEach(async () => {
  await harness.stop();
});

describe('the task a thread route presents', () => {
  it('carries the question a task waiting on the person asked', async () => {
    const { threadId, taskId } = await harness.startedTask({
      question: 'Which queue?',
      benchId: deskId,
    });
    const claimed = await harness.world.tasks.claim({
      benchId: deskId,
      taskId,
      now: new Date(),
    });
    if (claimed.kind !== 'claimed') throw new Error('The task was not claimed');
    await harness.world.tasks.applyUpdate({
      taskId,
      claimId: claimed.task.claimId ?? '',
      state: 'waiting_on_you',
      questionId: 'permission-question-1',
      now: new Date(),
    });

    const answer = await harness.request({
      method: 'GET',
      url: `/api/tasks/threads/${threadId}`,
    });

    expect(answer.statusCode).toBe(200);
    expect(answer.body).toMatchObject({
      tasks: [
        {
          id: taskId,
          state: 'waiting_on_you',
          questionId: 'permission-question-1',
        },
      ],
    });
  });
});
