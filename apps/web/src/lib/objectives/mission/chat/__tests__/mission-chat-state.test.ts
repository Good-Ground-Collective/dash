import { describe, expect, it } from 'vitest';
import type { MissionChat } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { MissionChatState } from '#lib/objectives/mission/chat/mission-chat-state.ts';

const at = new Date('2026-12-05T10:00:00Z');

class Chats {
  static of(changes: Partial<MissionChat> = {}): MissionChat {
    return {
      threadId: 'thread-1',
      taskId: 'task-1',
      state: 'running',
      agentId: 'agent-1',
      agentName: 'Atlas',
      benchId: 'bench-1',
      benchName: 'Studio Mac',
      claudeTokenId: null,
      trustedLogins: [],
      baseBranch: 'main',
      ticketsInFlight: 2,
      pausedAt: null,
      pauseRequestedAt: null,
      stopRequestedAt: null,
      ...changes,
    };
  }

  static state(changes: Partial<MissionChat> = {}): MissionChatState {
    return new MissionChatState({ chat: Chats.of(changes) });
  }
}

describe('MissionChatState', () => {
  it.each<[Partial<MissionChat>, string, boolean, boolean, boolean]>([
    [{ state: 'queued' }, 'Starting', false, false, true],
    [{ state: 'running' }, 'Running', true, false, true],
    [{ state: 'waiting_on_you' }, 'Waiting on you', false, false, true],
    [{ state: 'resumable' }, 'Resumable', false, false, true],
    [{ pausedAt: at }, 'Paused', false, true, true],
    [{ state: 'resumable', pausedAt: at }, 'Paused', false, true, true],
    [{ pauseRequestedAt: at }, 'Pausing', false, false, true],
    [{ pausedAt: at, stopRequestedAt: at }, 'Stopping', false, false, false],
    [{ state: 'done' }, 'Done', false, false, false],
    [{ state: 'failed' }, 'Failed', false, false, false],
    [
      { state: 'cancelled', stopRequestedAt: at },
      'Cancelled',
      false,
      false,
      false,
    ],
  ])(
    'reads %o as %s with its controls',
    (changes, label, canPause, canResume, canStop) => {
      expect(Chats.state(changes)).toMatchObject({
        label,
        canPause,
        canResume,
        canStop,
      });
    },
  );

  it('links to the chat’s thread', () => {
    expect(Chats.state().href).toBe('/tasks/thread-1');
  });

  it('offers Start mission with no chat or an ended one, never an open one', () => {
    expect(MissionChatState.allowsStart(null)).toBe(true);
    expect(MissionChatState.allowsStart(Chats.of({ state: 'done' }))).toBe(
      true,
    );
    expect(MissionChatState.allowsStart(Chats.of({ state: 'queued' }))).toBe(
      false,
    );
  });
});
