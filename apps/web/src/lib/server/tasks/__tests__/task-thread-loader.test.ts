import { describe, expect, it } from 'vitest';
import { SampleTasks } from '#lib/tasks/__tests__/support/sample-tasks.ts';
import { ChatAnswers } from '#lib/server/tasks/__tests__/support/chat-answers.ts';
import {
  benches,
  thread,
  threadId,
  TaskVisit,
} from '#lib/server/tasks/__tests__/support/task-visit.ts';
import { MissionControlTaskThreadLoader } from '#lib/server/tasks/task-thread-loader.ts';

const apiBaseUrl = 'https://api.example.test';

describe('MissionControlTaskThreadLoader', () => {
  const loader = new MissionControlTaskThreadLoader({ apiBaseUrl });

  it('reads the thread with its tasks and the benches', async () => {
    const visit = new TaskVisit({
      path: `/tasks/${threadId}`,
      answers: {
        ...benches,
        [`/api/tasks/threads/${threadId}`]: {
          status: 200,
          body: { thread, tasks: [SampleTasks.task({ threadId })] },
        },
      },
    });

    const data = await loader.load(visit.event);

    expect(data.thread.status).toBe('loaded');
    expect(data.benches?.benches[0]?.online).toBe(false);
  });

  it('answers 404 for a thread that is not the person’s', async () => {
    const visit = new TaskVisit({
      path: `/tasks/${threadId}`,
      answers: {
        ...benches,
        [`/api/tasks/threads/${threadId}`]: {
          status: 404,
          body: { code: 'THREAD_NOT_FOUND' },
        },
      },
    });

    await expect(loader.load(visit.event)).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('MissionControlTaskThreadLoader for a chat', () => {
  const loader = new MissionControlTaskThreadLoader({ apiBaseUrl });

  it('reads the chat and no transcript, however often the page loads again', async () => {
    const chatTask = SampleTasks.task({ threadId, kind: 'chat' });
    const visit = new TaskVisit({
      path: `/tasks/${threadId}`,
      answers: ChatAnswers.of({ task: chatTask }),
    });

    const data = await loader.load(visit.event);
    await loader.load(visit.event);

    expect(data.chat).toMatchObject({
      status: 'loaded',
      task: { openQuestions: [{ questionId: 'q1' }] },
    });
    expect(visit.asked.filter((key) => key.includes('/transcript'))).toEqual(
      [],
    );
    expect(
      visit.asked.filter((key) => key === `/api/tasks/${chatTask.id}`),
    ).toHaveLength(2);
  });

  it('keeps the page when the chat did not load, and reads no chat for research', async () => {
    const chatTask = SampleTasks.task({ threadId, kind: 'chat' });
    const failing = new TaskVisit({
      path: `/tasks/${threadId}`,
      answers: {
        ...benches,
        [`/api/tasks/threads/${threadId}`]: {
          status: 200,
          body: { thread, tasks: [chatTask] },
        },
      },
    });
    const research = new TaskVisit({
      path: `/tasks/${threadId}`,
      answers: {
        ...benches,
        [`/api/tasks/threads/${threadId}`]: {
          status: 200,
          body: { thread, tasks: [SampleTasks.task({ threadId })] },
        },
      },
    });

    expect((await loader.load(failing.event)).chat).toEqual({
      status: 'failed',
    });
    expect((await loader.load(research.event)).chat).toBeNull();
  });
});
