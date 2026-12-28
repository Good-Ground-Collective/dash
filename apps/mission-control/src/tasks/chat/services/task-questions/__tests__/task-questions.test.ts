import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let services: TaskServicesWorld;
beforeEach(async () => {
  services = new TaskServicesWorld();
  await services.allowPersonalWork();
  services.startClock();
});
afterEach(() => {
  vi.useRealTimers();
});

const asAda = { userId: taskIds.ada, workspaceId: foundingWorkspaceId };

describe('SessionTaskQuestions', () => {
  it('lists every question its agent asked, open and closed, oldest first', async () => {
    const { task, claimId } = await services.chatClaimed();
    await services.benchQueue.update({
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.deskBench,
      taskId: task.id,
      claimId,
      state: 'running',
      sessionId: 'session-1',
    });
    const asked = { principalId: taskIds.deskBench, sessionId: 'session-1' };
    const answered = AgentQuestionFixtures.recording(asked);
    await services.questions.record(answered);
    await services.questions.answer(
      answered.id,
      AgentQuestionFixtures.answerMessage(answered.id),
      taskIds.ada,
    );
    vi.advanceTimersByTime(1000);
    const open = AgentQuestionFixtures.recording(asked);
    await services.questions.record(open);

    const { questions } = await services.chats.view({
      ...asAda,
      taskId: task.id,
    });

    expect(questions).toMatchObject([
      {
        questionId: answered.id,
        status: 'answered',
        header: 'Cache',
        text: 'Which approach should the widget cache use?',
        answer: [{ selected: ['In memory'] }],
      },
      { questionId: open.id, status: 'open', closedAt: null, answer: null },
    ]);
  });
});
