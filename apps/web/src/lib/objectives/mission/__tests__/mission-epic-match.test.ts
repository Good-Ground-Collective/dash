import { describe, expect, it } from 'vitest';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';
import { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';

class Twins {
  static epic(repository: string, id: string) {
    return SampleObjectives.epic({
      id,
      title: id,
      url: `https://github.com/${repository}/issues/11`,
      status: 'active',
    });
  }

  static mission(props: {
    order: 'foreign-first' | 'local-first';
    epicInFlight: string;
    repository?: string | null;
  }) {
    const foreign = Twins.epic('acme/api', 'foreign');
    const local = Twins.epic('orchard/sync', 'local');
    const base = SampleMissions.initiative();
    const report = {
      ...base,
      repository:
        props.repository === undefined ? 'orchard/sync' : props.repository,
      status: {
        ...base.status,
        epicInFlight: props.epicInFlight,
        startable: [],
        mergeable: [],
        blocked: [
          SampleMissions.item({ id: 'acme/api#5', epicId: 'acme/api#11' }),
          SampleMissions.item({ id: '6', epicId: '11' }),
        ],
        done: [],
      },
    };
    return new ObjectiveMission({
      report,
      initiative: SampleObjectives.initiative({
        epics:
          props.order === 'foreign-first' ? [foreign, local] : [local, foreign],
      }),
    });
  }

  static labels(mission: ObjectiveMission) {
    return Object.fromEntries(
      mission.epicOrder.map(({ id, label }) => [id, label]),
    );
  }
}

describe('MissionEpicMatch with epics numbered alike holding tickets', () => {
  it.each(['foreign-first', 'local-first'] as const)(
    'marks only the mission repository epic Now for a bare epicInFlight, listed %s',
    (order) => {
      const labels = Twins.labels(Twins.mission({ order, epicInFlight: '11' }));

      expect(labels['local']).toBe('Now');
      expect(labels['foreign']).not.toBe('Now');
    },
  );

  it.each(['foreign-first', 'local-first'] as const)(
    'marks only the epic a qualified epicInFlight names Now, listed %s',
    (order) => {
      const labels = Twins.labels(
        Twins.mission({ order, epicInFlight: 'acme/api#11' }),
      );

      expect(labels['foreign']).toBe('Now');
      expect(labels['local']).not.toBe('Now');
    },
  );
});
