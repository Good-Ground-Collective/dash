import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { TaskChatRefusals } from '#lib/tasks/chat/task-chat-refusals.ts';

class Refused {
  static with(status: number, code?: string) {
    return {
      error: new MissionControlError({ path: '/api/tasks', status, code }),
    };
  }
}

describe('TaskChatRefusals', () => {
  it('says the starter left, not that the chat ended, for TASK_STARTER_LEFT', () => {
    expect(TaskChatRefusals.of(Refused.with(409, 'TASK_STARTER_LEFT'))).toBe(
      'The person who started this is no longer in the workspace, so it can’t run.',
    );
    expect(
      TaskChatRefusals.of(Refused.with(409, 'TASK_ALREADY_ENDED')),
    ).toContain('This chat has ended');
  });

  it('says the starter left for a refused image upload too', () => {
    expect(
      TaskChatRefusals.ofImage(Refused.with(409, 'TASK_STARTER_LEFT')),
    ).toBe(
      'The person who started this is no longer in the workspace, so it can’t run.',
    );
    expect(
      TaskChatRefusals.ofImage(Refused.with(409, 'TASK_ALREADY_ENDED')),
    ).toContain('This chat has ended');
  });

  it('names the bench as the reason a model or effort was refused', () => {
    expect(
      TaskChatRefusals.of(Refused.with(422, 'TASK_BENCH_NO_CHAT_SETTINGS')),
    ).toContain('bench can’t change the model or effort');
    expect(TaskChatRefusals.of(Refused.with(422))).toBe(
      'Mission Control didn’t accept that message.',
    );
  });

  it('says a chat that is not found is gone', () => {
    expect(TaskChatRefusals.of(Refused.with(404))).toBe('That chat is gone.');
    expect(TaskChatRefusals.ofImage(Refused.with(404))).toBe(
      'That chat is gone.',
    );
  });
});
