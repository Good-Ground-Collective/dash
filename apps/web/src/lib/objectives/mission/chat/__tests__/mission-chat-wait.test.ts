import { describe, expect, it } from 'vitest';
import {
  type ChatTask,
  chatTaskSchema,
} from '#lib/api/tasks/task-chat-contracts.ts';
import { MissionChatWait } from '#lib/objectives/mission/chat/mission-chat-wait.ts';
import { SampleTasks } from '#lib/tasks/__tests__/support/sample-tasks.ts';

class Tasks {
  static loaded(changes: Partial<ChatTask> = {}) {
    const task = chatTaskSchema.parse({
      ...SampleTasks.task({ kind: 'chat' }),
      interruptRequestedAt: null,
      openQuestions: [],
      imagesAvailable: true,
      ...changes,
    });
    return { status: 'loaded' as const, task };
  }
}

const taskId = SampleTasks.task().id;

describe('MissionChatWait', () => {
  it.each<[Partial<ChatTask>, string | null]>([
    [{ waitingFor: 'claude_token' }, 'Waiting for a Claude token'],
    [{ waitingForBench: true }, 'Waiting for Studio Mac'],
    [
      { waitingForBench: true, waitingFor: 'claude_token' },
      'Waiting for Studio Mac',
    ],
    [{}, null],
    [{ state: 'running', waitingFor: 'claude_token' }, null],
  ])('reads a mission chat task with %o as %s', (changes, wait) => {
    expect(MissionChatWait.of({ taskId, task: Tasks.loaded(changes) })).toBe(
      wait,
    );
  });

  it('reads nothing from another task, or from one that did not load', () => {
    const task = Tasks.loaded({ waitingFor: 'claude_token' });

    expect(MissionChatWait.of({ taskId: 'another', task })).toBeNull();
    expect(
      MissionChatWait.of({ taskId, task: { status: 'failed' } }),
    ).toBeNull();
    expect(MissionChatWait.of({ taskId, task: null })).toBeNull();
  });
});
