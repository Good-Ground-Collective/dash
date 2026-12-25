import { describe, expect, it } from 'vitest';
import { PlannedWaveMissions } from '#lib/objectives/__tests__/support/planned-wave-missions.ts';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import type { MissionWave } from '#lib/objectives/mission/mission-rows.ts';
import { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';

class Waves {
  /** Planned wave numbers with gaps and a start above 1, as an initiative's global plan gives. */
  static planned(plannedWaves: Record<string, number>): MissionWave[] {
    return new ObjectiveMission({
      report: PlannedWaveMissions.of({
        report: SampleMissions.running(),
        plannedWaves,
      }),
    }).waves;
  }

  static unplanned(): MissionWave[] {
    return new ObjectiveMission({ report: SampleMissions.running() }).waves;
  }

  static summary(waves: MissionWave[]) {
    return waves.map(({ title, label, tickets }) => [
      title,
      label,
      tickets.map(({ id }) => id).sort(),
    ]);
  }
}

describe('PlannedWaveRows with planned waves', () => {
  const plannedWaves = {
    '40': 4,
    '42': 5,
    '44': 5,
    '46': 5,
    '47': 5,
    '45': 7,
    '48': 9,
  };

  it('keeps finished tickets in their planned wave and numbers the waves from 1', () => {
    expect(Waves.summary(Waves.planned(plannedWaves))).toEqual([
      ['Wave 1', 'Done · 1 of 1', ['40']],
      ['Wave 2', 'Now · 1 of 4', ['42', '44', '46', '47']],
      ['Wave 3', 'Blocked · 0 of 1', ['45']],
      ['Wave 4', 'Blocked · 0 of 1', ['48']],
    ]);
  });

  it('puts an open ticket with no planned wave after the last one and a finished one in Done', () => {
    const waves = Waves.planned({ '40': 1, '44': 2, '46': 2, '47': 2 });

    expect(Waves.summary(waves)).toEqual([
      ['Done', '1 ticket', ['42']],
      ['Wave 1', 'Done · 1 of 1', ['40']],
      ['Wave 2', 'Now · 0 of 3', ['44', '46', '47']],
      ['Wave 3', 'Blocked · 0 of 2', ['45', '48']],
    ]);
  });
});

describe('PlannedWaveRows without planned waves', () => {
  it('lists finished tickets in one Done group above the open waves, numbered as reported', () => {
    expect(Waves.summary(Waves.unplanned())).toEqual([
      ['Done', '2 tickets', ['40', '42']],
      ['Wave 1', 'Now · 0 of 3', ['44', '46', '47']],
      ['Wave 2', 'Blocked · 0 of 1', ['45']],
      ['Wave 3', 'Blocked · 0 of 1', ['48']],
    ]);
  });

  it('has only the Done group once every ticket is finished', () => {
    const report = SampleMissions.running({
      startable: [],
      inFlight: [],
      mergeable: [],
      awaitingHuman: [],
      blocked: [],
    });

    expect(Waves.summary(new ObjectiveMission({ report }).waves)).toEqual([
      ['Done', '2 tickets', ['40', '42']],
    ]);
  });
});

describe('PlannedWaveRows tickets', () => {
  it('says where each ticket stands', () => {
    const labels = Waves.unplanned()
      .flatMap(({ tickets }) => tickets)
      .map(({ id, label }) => [id, label]);

    expect(Object.fromEntries(labels)).toEqual({
      '40': 'Done',
      '42': 'Done',
      '44': 'In review',
      '45': 'Waiting on you',
      '46': 'In review',
      '47': 'Ready to start',
      '48': 'Waiting on a dependency',
    });
  });

  it('reads an in-flight ticket that is not in review as Building', () => {
    const report = SampleMissions.running({
      inFlight: [
        SampleMissions.item({ id: '1', wave: 1, status: 'in-progress' }),
      ],
    });

    const tickets = new ObjectiveMission({ report }).waves.flatMap(
      (wave) => wave.tickets,
    );

    expect(tickets.find(({ id }) => id === '1')?.label).toBe('Building');
  });
});
