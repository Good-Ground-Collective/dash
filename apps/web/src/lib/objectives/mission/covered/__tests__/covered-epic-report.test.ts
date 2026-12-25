import { describe, expect, it } from 'vitest';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';
import { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';

const epic = SampleObjectives.epic({
  url: 'https://github.com/acme-labs/api/issues/11',
});

const initiative = SampleObjectives.initiative({ epics: [epic] });

class Covered {
  static mission(): ObjectiveMission {
    return new ObjectiveMission({
      report: {
        ...SampleMissions.initiative(),
        coveredBy: { kind: 'initiative', id: 'PVT_1', title: 'Launch' },
      },
      initiative,
      epic,
    });
  }
}

describe('CoveredEpicReport', () => {
  it('keeps only the epic’s tickets, with counts to match and no Epic order', () => {
    const mission = Covered.mission();

    expect(mission.epicOrder).toEqual([]);
    expect(mission.buckets.map(({ key, count }) => [key, count])).toEqual([
      ['startable', 0],
      ['inFlight', 0],
      ['mergeable', 1],
      ['awaitingHuman', 0],
      ['blocked', 1],
      ['done', 1],
    ]);
  });

  it('numbers the epic’s open waves from 1 after its Done group', () => {
    const waves = Covered.mission().waves;

    expect(
      waves.map(({ title, tickets }) => [title, tickets.map(({ id }) => id)]),
    ).toEqual([
      ['Done', ['110']],
      ['Wave 1', ['111']],
      ['Wave 2', ['112']],
    ]);
  });

  it('keeps only the next actions that still have a ticket', () => {
    expect(Covered.mission().next.map(({ action }) => action)).toEqual([
      'merge',
    ]);
  });
});
