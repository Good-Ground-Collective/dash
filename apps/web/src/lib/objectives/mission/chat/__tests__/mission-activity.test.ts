import { describe, expect, it } from 'vitest';
import {
  type TranscriptEntry,
  transcriptEntrySchema,
} from '#lib/api/tasks/task-chat-contracts.ts';
import { MissionActivityWording } from '#lib/objectives/mission/chat/mission-activity-wording.ts';
import { MissionActivity } from '#lib/objectives/mission/chat/mission-activity.ts';
import type { TaskStateKind } from '#lib/tasks/task-state-view.ts';

const at = '2026-12-05T10:00:00Z';

/** A chat's lines, and what the agent reads as doing over them. */
class Transcript {
  static line(
    seq: number,
    role: TranscriptEntry['role'],
    props: { toolName?: string; waiting?: boolean } = {},
  ): TranscriptEntry {
    return transcriptEntrySchema.parse({
      id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
      seq,
      role,
      text: 'line',
      toolName: props.toolName ?? null,
      imageIds: [],
      createdAt: at,
      deliveredAt: role === 'owner' && props.waiting !== true ? at : null,
    });
  }

  static activity(
    entries: TranscriptEntry[],
    props: {
      taskState?: TaskStateKind | null;
      streaming?: string;
      pausedAt?: Date;
      wait?: string;
    } = {},
  ) {
    return MissionActivity.of({
      entries,
      streaming: props.streaming ?? '',
      taskState: props.taskState === undefined ? 'running' : props.taskState,
      pausedAt: props.pausedAt ?? null,
      wait: props.wait ?? null,
    });
  }
}

const turn = [
  Transcript.line(1, 'owner'),
  Transcript.line(2, 'tool', { toolName: 'Read' }),
  Transcript.line(3, 'tool', { toolName: 'Bash' }),
];

const notRunning = [
  'waiting-on-you',
  'resumable',
  'queued',
  'waiting-for-bench',
  'waiting-for-token',
  'done',
] as const;

describe('MissionActivity', () => {
  it('names the newest tool step while a turn runs', () => {
    expect(Transcript.activity(turn)).toEqual({
      kind: 'working',
      step: 'Bash',
    });
    expect(Transcript.activity(turn, { streaming: 'So' })).toEqual({
      kind: 'working',
      step: 'Bash',
    });
  });

  it('has no step between a message and the first tool', () => {
    const asked = [
      ...turn,
      Transcript.line(4, 'agent'),
      Transcript.line(5, 'owner'),
    ];

    expect(Transcript.activity(asked)).toEqual({ kind: 'working', step: null });
  });

  it('is waiting once the agent has replied, even with a message still on its way', () => {
    const replied = [...turn, Transcript.line(4, 'agent')];

    expect(Transcript.activity(replied)).toEqual({ kind: 'waiting' });
    expect(
      Transcript.activity([
        ...replied,
        Transcript.line(5, 'owner', { waiting: true }),
      ]),
    ).toEqual({ kind: 'waiting' });
  });

  it('is working again while the agent writes after its reply', () => {
    const replied = [...turn, Transcript.line(4, 'agent')];

    expect(Transcript.activity(replied, { streaming: 'Also' })).toEqual({
      kind: 'working',
      step: 'Bash',
    });
  });

  it('is waiting when the task is not running', () => {
    for (const taskState of notRunning) {
      expect(Transcript.activity(turn, { taskState }), taskState).toEqual({
        kind: 'waiting',
      });
    }
  });

  it('is paused when the mission is, whatever the task says', () => {
    const pausedAt = new Date(at);

    expect(Transcript.activity(turn, { pausedAt })).toEqual({ kind: 'paused' });
    expect(Transcript.activity(turn, { pausedAt, taskState: null })).toEqual({
      kind: 'paused',
    });
  });

  it('says nothing before the task is read', () => {
    expect(Transcript.activity(turn, { taskState: null })).toBeNull();
  });
});

describe('MissionActivity for a queued mission', () => {
  it('says what a queued mission waits for in place of Waiting, unless it is paused', () => {
    const wait = 'Waiting for a Claude token';
    const queued = { taskState: 'waiting-for-token', wait } as const;

    const waiting = Transcript.activity(turn, queued);
    const paused = Transcript.activity(turn, {
      ...queued,
      pausedAt: new Date(at),
    });

    expect(waiting).toEqual({ kind: 'waiting', on: wait });
    expect(paused).toEqual({ kind: 'paused' });
    expect(waiting && MissionActivityWording.label(waiting)).toBe(wait);
    expect(MissionActivityWording.label({ kind: 'waiting' })).toBe('Waiting');
  });
});
