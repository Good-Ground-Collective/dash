import { describe, expect, it } from 'vitest';
import {
  type ChatTask,
  chatTaskSchema,
} from '#lib/api/tasks/task-chat-contracts.ts';
import { taskBenchSchema } from '#lib/api/tasks/task-contracts.ts';
import { MissionChatWait } from '#lib/objectives/mission/chat/mission-chat-wait.ts';
import type { TaskChatState } from '#lib/server/tasks/task-chat-reader.ts';
import { SampleTasks } from '#lib/tasks/__tests__/support/sample-tasks.ts';
import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';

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

  static benches(online: boolean, id = benchId): TaskBenchChoices {
    const bench = taskBenchSchema.parse({
      benchId: id,
      name: 'Studio Mac',
      online,
      allowed: true,
      ready: true,
      reason: null,
    });
    return { benches: [bench], defaultBenchId: null };
  }
}

const taskId = SampleTasks.task().id;

const benchId = '30000000-0000-4000-8000-000000000001';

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
    expect(
      MissionChatWait.of({
        taskId,
        task: Tasks.loaded(changes),
        benches: Tasks.benches(true),
      }),
    ).toBe(wait);
  });

  it.each<Partial<ChatTask>>([{}, { waitingFor: 'claude_token' }])(
    'waits for an offline bench with a task with %o',
    (changes) => {
      const task = Tasks.loaded(changes);

      expect(
        MissionChatWait.of({ taskId, task, benches: Tasks.benches(false) }),
      ).toBe('Waiting for Studio Mac');
    },
  );

  it.each<[string, TaskBenchChoices | null]>([
    [
      'a bench Dash has no word on',
      Tasks.benches(false, '30000000-0000-4000-8000-000000000002'),
    ],
    ['no benches at all', null],
  ])('reads %s as online', (_case, choices) => {
    const task = Tasks.loaded({ waitingFor: 'claude_token' });

    expect(MissionChatWait.of({ taskId, task, benches: choices })).toBe(
      'Waiting for a Claude token',
    );
  });

  it('reads nothing from another task, or from one that did not load', () => {
    const task = Tasks.loaded({ waitingFor: 'claude_token' });
    const read = (of: { taskId: string; task: TaskChatState | null }) =>
      MissionChatWait.of({ ...of, benches: null });

    expect(read({ taskId: 'another', task })).toBeNull();
    expect(read({ taskId, task: { status: 'failed' } })).toBeNull();
    expect(read({ taskId, task: null })).toBeNull();
  });
});
