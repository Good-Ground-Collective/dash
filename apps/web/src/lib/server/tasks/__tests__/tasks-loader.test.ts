import { afterEach, describe, expect, it, vi } from 'vitest';
import { SampleTasks } from '#lib/tasks/__tests__/support/sample-tasks.ts';
import {
  benches,
  benchId,
  thread,
  threadId,
  TaskVisit,
} from '#lib/server/tasks/__tests__/support/task-visit.ts';
import { MissionControlTasksLoader } from '#lib/server/tasks/tasks-loader.ts';

const apiBaseUrl = 'https://api.example.test';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlTasksLoader', () => {
  const loader = new MissionControlTasksLoader({ apiBaseUrl });

  it('lists open threads with the benches and the default bench', async () => {
    const visit = new TaskVisit({
      path: '/tasks',
      answers: {
        ...benches,
        '/api/tasks/threads?status=open': {
          status: 200,
          body: {
            threads: [
              { ...thread, latestTask: SampleTasks.task({ threadId }) },
            ],
          },
        },
      },
    });

    const data = await loader.load(visit.event);

    expect(data.showing).toBe('open');
    expect(
      data.threads.status === 'loaded' && data.threads.threads,
    ).toHaveLength(1);
    expect(data.benches?.defaultBenchId).toBe(benchId);
  });

  it('lists the answered threads when the Answered filter is on', async () => {
    const visit = new TaskVisit({
      path: '/tasks?status=answered',
      answers: {
        ...benches,
        '/api/tasks/threads?status=answered': {
          status: 200,
          body: { threads: [] },
        },
      },
    });

    const data = await loader.load(visit.event);

    expect(data.showing).toBe('answered');
    expect(visit.asked).toContain('/api/tasks/threads?status=answered');
  });

  it('keeps the page when the threads cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const data = await loader.load(
      new TaskVisit({ path: '/tasks', answers: benches }).event,
    );

    expect(data.threads).toEqual({ status: 'failed' });
  });

  it('sends a signed-out visitor to sign in', async () => {
    await expect(
      loader.load(
        new TaskVisit({ path: '/tasks', answers: {}, signedOut: true }).event,
      ),
    ).rejects.toMatchObject({ status: 303 });
  });
});
