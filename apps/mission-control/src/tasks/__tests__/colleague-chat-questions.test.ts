import { afterEach, describe, expect, it, vi } from 'vitest';

import { harnessWebOrigin } from '#src/auth/__tests__/support/service-account-harness.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { ColleagueChatQuestion } from '#src/tasks/__tests__/support/chat/colleague-chat-question.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let harness: TasksHarness;
afterEach(async () => {
  await harness.stop();
});

describe('a question of the chat a colleague started on the bench Ada paired', () => {
  it('is read and answered by the colleague, and the chat is announced to the workspace once', async () => {
    harness = await TasksHarness.start();
    const { benchId, taskId } =
      await ColleagueChatQuestion.runningChat(harness);
    const { app, questionId, itemId } = await ColleagueChatQuestion.asked({
      harness,
      benchId,
    });
    const headers = { origin: harnessWebOrigin, cookie: harness.otherCookie };

    const chat = await harness.request({
      method: 'GET',
      url: `/api/tasks/${taskId}`,
      cookie: harness.otherCookie,
    });
    const read = await app.inject({
      method: 'GET',
      url: `/api/needs-you/${questionId}/question`,
      headers,
    });
    harness.published.length = 0;
    const answered = await app.inject({
      method: 'POST',
      url: `/api/needs-you/${itemId}/answer`,
      headers: { ...headers, 'content-type': 'application/json' },
      payload: AgentQuestionFixtures.answerBody(questionId),
    });
    await vi.waitFor(() => {
      expect(harness.eventsOf('task.updated')).not.toEqual([]);
    });
    await new Promise((resolve) => setImmediate(resolve));
    await app.close();

    expect([chat.statusCode, read.statusCode, answered.statusCode]).toEqual([
      200, 200, 200,
    ]);
    expect(chat.body).toMatchObject({
      openQuestions: [{ questionId, needsYouItemId: itemId }],
    });
    expect(read.json()).toMatchObject({ status: 'open' });
    await expect(harness.questions.find(questionId)).resolves.toMatchObject({
      answeredByUserId: harness.otherId(),
    });
    expect(
      harness.eventsOf('question.closed').map((event) => event.audience),
    ).toEqual(
      [harness.ownerId(), harness.otherId()].map((userId) => ({
        kind: 'person',
        userId,
        workspaceId: foundingWorkspaceId,
      })),
    );
    expect(
      harness.eventsOf('task.updated').map((event) => event.audience),
    ).toEqual([{ kind: 'workspace', workspaceId: foundingWorkspaceId }]);
  });
});

describe('a permission ask of that chat', () => {
  it('lets the colleague allow a permission ask of the chat they started', async () => {
    harness = await TasksHarness.start();
    const { benchId } = await ColleagueChatQuestion.runningChat(harness);
    const { app, questionId, itemId } = await ColleagueChatQuestion.asked({
      harness,
      benchId,
      permission: true,
    });
    const headers = { origin: harnessWebOrigin, cookie: harness.otherCookie };

    const read = await app.inject({
      method: 'GET',
      url: `/api/needs-you/${questionId}/question`,
      headers,
    });
    const answered = await app.inject({
      method: 'POST',
      url: `/api/needs-you/${itemId}/answer`,
      headers: { ...headers, 'content-type': 'application/json' },
      payload: AgentQuestionFixtures.decisionBody(questionId, {
        behavior: 'allow',
      }),
    });
    await app.close();

    expect(read.json()).toMatchObject({ mayAnswer: true });
    expect(answered.statusCode).toBe(200);
  });
});
