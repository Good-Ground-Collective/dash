import { describe, expect, it } from 'vitest';
import { PlannedWaveMissions } from '#lib/objectives/__tests__/support/planned-wave-missions.ts';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';
import type { ObjectiveMissionReport } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';

class CurrentEpic {
  static of(report: ObjectiveMissionReport) {
    const initiative = SampleObjectives.initiative({
      epics: [
        SampleObjectives.epic({
          id: 'E_11',
          title: 'Sync queue',
          url: 'https://github.com/orchard/sync/issues/11',
        }),
      ],
    });
    const mission = new ObjectiveMission({ report, initiative });
    const row = mission.epicOrder.find(({ id }) => id === 'E_11');
    return {
      label: row?.label,
      waves: mission.waves.map(({ title }) => title),
    };
  }
}

describe('MissionWaveWording current epic', () => {
  it('names the current wave among the epic’s planned waves, numbered from 1', () => {
    const report = PlannedWaveMissions.of({
      report: SampleMissions.initiative(),
      plannedWaves: { '110': 3, '111': 5, '112': 8 },
    });

    expect(CurrentEpic.of(report)).toEqual({
      label: 'Now · Wave 2 of 3',
      waves: ['Wave 1', 'Wave 2', 'Wave 3'],
    });
  });

  it('counts to the last open wave when the report has no planned waves', () => {
    expect(CurrentEpic.of(SampleMissions.initiative())).toEqual({
      label: 'Now · Wave 1 of 2',
      waves: ['Done', 'Wave 1', 'Wave 2'],
    });
  });

  it('says only Now when the epic in flight has no open ticket', () => {
    const base = SampleMissions.initiative();
    const report = {
      ...base,
      status: { ...base.status, mergeable: [], blocked: [] },
    };

    expect(CurrentEpic.of(report)).toEqual({ label: 'Now', waves: ['Done'] });
  });
});
