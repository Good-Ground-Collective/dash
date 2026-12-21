import { describe, expect, it } from 'vitest';
import { SampleTasks } from '#lib/tasks/__tests__/support/sample-tasks.ts';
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
