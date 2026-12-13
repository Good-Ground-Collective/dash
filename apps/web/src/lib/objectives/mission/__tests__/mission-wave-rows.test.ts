import { describe, expect, it } from 'vitest';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';

describe('ObjectiveMission wave tickets', () => {
  const waves = new ObjectiveMission({ report: SampleMissions.running() })
    .waves;

  it('lists the tickets of the Now wave with their state', () => {
    const now = waves.find(({ standing }) => standing === 'now');

    expect(
      now?.tickets.map(({ reference, label }) => [reference, label]).sort(),
    ).toEqual([
      ['#44', 'In review'],
      ['#46', 'In review'],
      ['#47', 'Ready to start'],
    ]);
  });

  it('lists no tickets for a wave that is done or blocked', () => {
    expect(
      waves
        .filter(({ standing }) => standing !== 'now')
        .map(({ tickets }) => tickets.length),
    ).toEqual([0, 0, 0]);
  });

  it('reads a blocked ticket as waiting on a dependency, an in-flight one as building, and an awaiting-human one as waiting on you', () => {
    const states = new Map<string, string>();
    const report = SampleMissions.running({
      startable: [],
      mergeable: [],
      inFlight: [
        SampleMissions.item({ id: '1', wave: 1, status: 'in-progress' }),
      ],
      blocked: [SampleMissions.item({ id: '2', wave: 1 })],
      awaitingHuman: [
        SampleMissions.item({ id: '3', wave: 1, action: 'human' }),
      ],
    });
    const now = new ObjectiveMission({ report }).waves.find(
      ({ standing }) => standing === 'now',
    );
    for (const { id, label } of now?.tickets ?? []) states.set(id, label);

    expect(Object.fromEntries(states)).toEqual({
      '1': 'Building',
      '2': 'Waiting on a dependency',
      '3': 'Waiting on you',
    });
  });
});

describe('ObjectiveMission wave tickets that are done', () => {
  it('reads a done ticket in the Now wave as Done while an unfinished one keeps the wave Now', () => {
    const report = SampleMissions.running({
      startable: [],
      mergeable: [],
      awaitingHuman: [],
      blocked: [],
      inFlight: [
        SampleMissions.item({ id: '1', wave: 1, status: 'in-progress' }),
      ],
      done: [SampleMissions.item({ id: '2', wave: 1, status: 'done' })],
    });
    const now = new ObjectiveMission({ report }).waves.find(
      ({ standing }) => standing === 'now',
    );

    expect(now?.tickets.map(({ id, label }) => [id, label])).toEqual([
      ['1', 'Building'],
      ['2', 'Done'],
    ]);
  });
});
