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
      network: 'internet',
      agentId: 'agent-1',
      agentName: 'Atlas',
      agentHue: 'violet',
      benchId: 'bench-1',
      benchName: 'Studio Mac',
      claudeTokenId: null,
      claudeTokenLabel: null,
      spendUsd: 0,
      trustedLogins: [],
      baseBranch: 'main',
      ticketsInFlight: 2,
      pausedAt: null,
      pauseRequestedAt: null,
      stopRequestedAt: null,
      ...changes,
    };
  }

  static state(
    changes: Partial<MissionChat> = {},
    wait: string | null = null,
  ): MissionChatState {
    return new MissionChatState({ chat: Chats.of(changes), wait });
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

  it('says what a queued mission waits for in place of Starting, in the same tone', () => {
    const waiting = Chats.state(
      { state: 'queued' },
      'Waiting for a Claude token',
    );

    expect(waiting).toMatchObject({
      standing: 'starting',
      label: 'Waiting for a Claude token',
      tone: Chats.state({ state: 'queued' }).tone,
    });
  });

  it.each<[Partial<MissionChat>, string]>([
    [{ state: 'queued', pausedAt: at }, 'Paused'],
    [{ state: 'queued', pauseRequestedAt: at }, 'Pausing'],
    [{ state: 'queued', stopRequestedAt: at }, 'Stopping'],
    [{ state: 'cancelled' }, 'Cancelled'],
    [{ state: 'running' }, 'Running'],
  ])('reads %o as %s whatever it is said to wait for', (changes, label) => {
    expect(Chats.state(changes, 'Waiting for Studio Mac').label).toBe(label);
  });

  it('links to the chat’s thread', () => {
    expect(Chats.state().href).toBe('/tasks/thread-1');
  });
});

describe('MissionChatState given why the mission failed', () => {
  const failure = 'Failed: Its credentials were revoked';

  it('says why a failed mission failed in place of Failed, in the same tone', () => {
    const failed = new MissionChatState({
      chat: Chats.of({ state: 'failed' }),
      failure,
    });

    expect(failed).toMatchObject({
      standing: 'failed',
      label: failure,
      tone: 'bad',
    });
  });

  it.each<[Partial<MissionChat>, string]>([
    [{ state: 'running' }, 'Running'],
    [{ state: 'queued' }, 'Starting'],
    [{ state: 'cancelled' }, 'Cancelled'],
    [{ state: 'done' }, 'Done'],
  ])('reads %o as %s whatever failure it is given', (changes, label) => {
    const state = new MissionChatState({
      chat: Chats.of(changes),
      failure,
    });

    expect(state.label).toBe(label);
  });
});
