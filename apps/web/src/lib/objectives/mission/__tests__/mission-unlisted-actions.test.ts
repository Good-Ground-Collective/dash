import { describe, expect, it } from 'vitest';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';

class Unlisted {
  static report(
    overrides: Parameters<typeof SampleMissions.running>[0] = {},
    repository: string | null = 'orchard/sync',
  ) {
    const base = SampleMissions.running();

    return {
      ...base,
      repository,
      status: {
        ...base.status,
        next: ['abandon', 'start'],
        counts: { ...base.status.counts, awaitingHuman: 0 },
        awaitingHuman: [],
        inFlight: [
          SampleMissions.item({
            id: '71',
            title: 'Park the spike',
            action: 'pause',
          }),
          SampleMissions.item({
            id: '72',
            title: 'Rework the planner',
            action: 'abandon',
            status: 'in-progress',
            pr: { number: 80 },
            reasons: [{ code: 'future-reason', detail: 'Unknown to Dash.' }],
          }),
        ],
        ...overrides,
      },
    };
  }

  static mission(
    overrides: Parameters<typeof SampleMissions.running>[0] = {},
    repository: string | null = 'orchard/sync',
  ) {
    return new ObjectiveMission({
      report: Unlisted.report(overrides, repository),
    });
  }
}

describe('ObjectiveMission with actions Dash has no words for', () => {
  it('shows each item with its raw action, with or without a pull request', () => {
    expect(Unlisted.mission().unlisted).toEqual([
      {
        id: '71',
        reference: '#71',
        title: 'Park the spike',
        action: 'pause',
        pullReference: null,
      },
      {
        id: '72',
        reference: '#72',
        title: 'Rework the planner',
        action: 'abandon',
        pullReference: '#80',
      },
    ]);
  });

  it('keeps them out of the next list, which holds only what the orchestrator will do', () => {
    expect(Unlisted.mission().next.map(({ action }) => action)).toEqual([
      'start',
    ]);
  });

  it('still lists the pull request of an item with an unknown action', () => {
    expect(
      Unlisted.mission().pulls.map(({ number, ticketReference }) => [
        number,
        ticketReference,
      ]),
    ).toContainEqual([80, '#72']);
  });

  it('lists nothing when every action is one Dash knows', () => {
    expect(
      new ObjectiveMission({ report: SampleMissions.running() }).unlisted,
    ).toEqual([]);
  });
});

describe('ObjectiveMission state with actions Dash has no words for', () => {
  const unlistedWaiting = SampleMissions.item({
    id: '73',
    action: 'escalate',
    status: 'in-review',
  });

  it('is not waiting on you for a ticket whose action Dash does not know', () => {
    const mission = Unlisted.mission({
      next: [],
      counts: { ...SampleMissions.running().status.counts, awaitingHuman: 1 },
      awaitingHuman: [unlistedWaiting],
      startable: [],
    });

    expect(mission.state).toBe('running');
    expect(mission.waiting).toEqual([]);
    expect(mission.unlisted.map(({ id }) => id)).toContain('73');
  });

  it('is still waiting on you for a ticket that waits on a person, whatever else is unlisted', () => {
    const human = SampleMissions.item({ id: '74', action: 'human' });
    const mission = Unlisted.mission({
      next: ['abandon'],
      counts: { ...SampleMissions.running().status.counts, awaitingHuman: 2 },
      awaitingHuman: [human, unlistedWaiting],
      startable: [],
    });

    expect(mission.state).toBe('waiting');
    expect(mission.waiting.map(({ id }) => id)).toEqual(['74']);
  });

  it('does not count an action Dash does not know as work for the orchestrator', () => {
    const mission = Unlisted.mission({
      next: ['abandon'],
      counts: { ...SampleMissions.running().status.counts, awaitingHuman: 1 },
      awaitingHuman: [SampleMissions.item({ id: '75', action: 'human' })],
      startable: [],
    });

    expect(mission.state).toBe('waiting');
  });
});
