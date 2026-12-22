import { describe, expect, it, vi } from 'vitest';
import { SampleTasks } from '#lib/tasks/__tests__/support/sample-tasks.ts';
import { ChatAnswers } from '#lib/server/tasks/__tests__/support/chat-answers.ts';
import {
  benches,
  thread,
  threadId,
  TaskVisit,
} from '#lib/server/tasks/__tests__/support/task-visit.ts';
import { MissionControlTaskTranscriptLoader } from '#lib/server/tasks/task-transcript-loader.ts';

describe('MissionControlTaskTranscriptLoader', () => {
  const loader = new MissionControlTaskTranscriptLoader({
    apiBaseUrl: 'https://api.example.test',
  });

  it('reads the transcript of the latest task when it is a chat', async () => {
    const chatTask = SampleTasks.task({ threadId, kind: 'chat' });
    const visit = new TaskVisit({
      path: `/tasks/${threadId}`,
      answers: ChatAnswers.of({ task: chatTask }),
    });

    const data = await loader.load(visit.event);

    expect(data.transcript).toMatchObject({
      status: 'loaded',
      taskId: chatTask.id,
      entries: [{ seq: 1, text: 'Hello' }],
    });
  });

  it('reads no transcript for research, and keeps the page when the read fails', async () => {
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
    const failing = new TaskVisit({
      path: `/tasks/${threadId}`,
      answers: {
        ...benches,
        [`/api/tasks/threads/${threadId}`]: {
          status: 200,
          body: {
            thread,
            tasks: [SampleTasks.task({ threadId, kind: 'chat' })],
          },
        },
      },
    });

    expect((await loader.load(research.event)).transcript).toBeNull();
    expect((await loader.load(failing.event)).transcript).toEqual({
      status: 'failed',
    });
  });
});

describe('MissionControlTaskTranscriptLoader when the thread cannot be read', () => {
  const loader = new MissionControlTaskTranscriptLoader({
    apiBaseUrl: 'https://api.example.test',
  });

  it('answers a failed transcript when the thread cannot be read', async () => {
    const visit = new TaskVisit({
      path: `/tasks/${threadId}`,
      answers: {
        ...benches,
        [`/api/tasks/threads/${threadId}`]: { status: 500, body: {} },
      },
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect((await loader.load(visit.event)).transcript).toEqual({
      status: 'failed',
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(threadId));
    warn.mockRestore();
  });
});
