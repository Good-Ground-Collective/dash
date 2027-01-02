import { describe, expect, it } from 'vitest';
import {
  taskId,
  threadId,
} from '#lib/tasks/chat/__tests__/support/chat-samples.ts';
import { TaskChatLiveEvents } from '#lib/tasks/chat/task-chat-live-events.ts';

describe('TaskChatLiveEvents.sessionOptionsUpdatedFor', () => {
  it('takes the event of the chat asked when it arrives, and no other', () => {
    let shown: string | null = null;
    const { name, schema } = TaskChatLiveEvents.sessionOptionsUpdatedFor(
      () => shown,
    );
    const taken = () => schema.safeParse({ taskId, threadId }).success;

    expect(name).toBe('task.session-options-updated');
    expect(taken()).toBe(false);

    shown = taskId;
    expect(taken()).toBe(true);
  });
});
