import { describe, expect, it } from 'vitest';
import {
  type ChatTask,
  chatTaskSchema,
} from '#lib/api/tasks/task-chat-contracts.ts';
import { MissionChatFailure } from '#lib/objectives/mission/chat/mission-chat-failure.ts';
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

describe('MissionChatFailure', () => {
  it('says why the mission chat’s task failed', () => {
    const task = Tasks.loaded({
      state: 'failed',
      failureReason: 'credentials_revoked',
    });

    expect(MissionChatFailure.of({ taskId, task })).toBe(
      'Failed: Its credentials were revoked',
    );
    expect(MissionChatFailure.of({ taskId: 'another', task })).toBeNull();
  });

  it('reads nothing from a task that has not failed or did not load', () => {
    expect(MissionChatFailure.of({ taskId, task: Tasks.loaded() })).toBeNull();
    expect(
      MissionChatFailure.of({ taskId, task: { status: 'failed' } }),
    ).toBeNull();
  });
});
