import { describe, expect, it } from 'vitest';
import {
  missionReadinessSchema,
  objectiveMissionResponseSchema,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';

class MissionWire {
  static running(): { mission: { status: { v: number } } } {
    return JSON.parse(JSON.stringify({ mission: SampleMissions.running() }));
  }
}

describe('objectiveMissionResponseSchema', () => {
  it('reads when the mission last reported as a date and keeps the v1 status', () => {
    const { mission } = objectiveMissionResponseSchema.parse(
      MissionWire.running(),
    );

    expect(mission?.reportedAt).toEqual(new Date('2026-12-05T10:00:00Z'));
    expect(mission?.status.counts.mergeable).toBe(1);
  });

  it('reads when Mission Control received the report', () => {
    const { mission } = objectiveMissionResponseSchema.parse(
      MissionWire.running(),
    );

    expect(mission?.receivedAt).toEqual(new Date('2026-12-05T10:00:05Z'));
  });

  it('keeps a stored run and reads a status without one', () => {
    const wire = MissionWire.running();
    const withoutRun = objectiveMissionResponseSchema.parse(wire);
    const run = {
      goAhead: {
        givenAt: '2026-12-10T09:30:00Z',
        trustedLogins: ['review-bot[bot]'],
        baseBranch: 'main',
        bases: { 'example/widgets': 'main' },
        subset: null,
      },
      settled: [],
    };
    Object.assign(wire.mission.status, { run });
    const withRun = objectiveMissionResponseSchema.parse(wire);

    expect(withoutRun.mission?.status.run).toBeUndefined();
    expect(withRun.mission?.status.run?.goAhead.baseBranch).toBe('main');
  });

  it('reads no mission as null', () => {
    expect(objectiveMissionResponseSchema.parse({ mission: null })).toEqual({
      mission: null,
      missionChat: null,
    });
  });

  it('refuses a status of any other version', () => {
    const wire = MissionWire.running();
    wire.mission.status.v = 2;

    expect(objectiveMissionResponseSchema.safeParse(wire).success).toBe(false);
  });
});

describe('objectiveMissionResponseSchema missionChat', () => {
  it('reads a mission chat with no snapshot, its control times as dates', () => {
    const chat = {
      threadId: 'thread-1',
      taskId: 'task-1',
      state: 'running',
      agentId: null,
      agentName: null,
      benchId: null,
      benchName: 'Studio Mac',
      claudeTokenId: null,
      trustedLogins: [],
      baseBranch: 'main',
      ticketsInFlight: 1,
      pausedAt: '2026-12-05T10:00:00Z',
      pauseRequestedAt: null,
      stopRequestedAt: null,
    };

    const { mission, missionChat } = objectiveMissionResponseSchema.parse({
      mission: null,
      missionChat: chat,
    });

    expect(mission).toBeNull();
    expect(missionChat).toEqual({
      ...chat,
      agentHue: 'neutral',
      claudeTokenLabel: null,
      spendUsd: 0,
      network: 'internet',
      pausedAt: new Date('2026-12-05T10:00:00Z'),
    });
  });
});

describe('missionReadinessSchema', () => {
  it('reads a report with the host line', () => {
    const report = {
      ready: false,
      checks: [{ id: 'host', status: 'fail', detail: '“Desk” is not a Mac.' }],
    };

    expect(missionReadinessSchema.parse(report)).toEqual(report);
  });

  it.each([
    {
      title: 'keeps whether and where a preparation chat can run',
      preparation: {
        helps: true,
        available: false,
        reason: '“Desk” can’t run agents.',
        repository: null,
        suggestedRepositories: ['acme/app'],
      },
      kept: {
        helps: true,
        available: false,
        repository: null,
        suggestedRepositories: ['acme/app'],
      },
    },
    {
      title: 'takes an answer that says only whether a chat would help',
      preparation: { helps: true },
      kept: { helps: true },
    },
  ])('$title', ({ preparation, kept }) => {
    const report = {
      ready: true,
      checks: [{ id: 'breakdown', status: 'warn', detail: 'No tickets yet.' }],
    };

    expect(missionReadinessSchema.parse({ ...report, preparation })).toEqual({
      ...report,
      preparation: kept,
    });
  });
});

describe('missionReadinessSchema check ids', () => {
  it('reads a check it doesn’t know', () => {
    const checks = [{ id: 'quota', status: 'warn', detail: 'Nearly spent.' }];

    expect(
      missionReadinessSchema.parse({ ready: true, checks }).checks,
    ).toEqual(checks);
  });
});
