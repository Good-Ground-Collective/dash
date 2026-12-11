import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';
import { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';

/** Builds missions whose acme/api and orchard/sync epics are both numbered 11. */
export class TwinEpicMissions {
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
    const foreign = TwinEpicMissions.epic('acme/api', 'foreign');
    const local = TwinEpicMissions.epic('orchard/sync', 'local');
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
