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
}

describe('MissionEpicReference', () => {
  const references = (repository: string | null) =>
    Object.fromEntries(
      Twins.mission({
        order: 'foreign-first',
        epicInFlight: '11',
        repository,
      }).epicOrder.map(({ id, reference }) => [id, reference]),
    );

  it('names a listed epic of another repository by its repository', () => {
    expect(references('orchard/sync')).toMatchObject({
      foreign: 'api#11',
      local: '#11',
    });
  });

  it('shows #n for every listed GitHub epic when the repository is unknown', () => {
    expect(references(null)).toMatchObject({
      foreign: '#11',
      local: '#11',
    });
  });

  it('leaves a Jira epic as its key', () => {
    const base = SampleMissions.initiative();
    const mission = new ObjectiveMission({
      report: {
        ...base,
        repository: 'orchard/sync',
        status: {
          ...base.status,
          epicInFlight: 'DL-11',
          startable: [],
          mergeable: [],
          blocked: [SampleMissions.item({ id: 'DL-12', epicId: 'DL-11' })],
          done: [],
        },
      },
      initiative: SampleObjectives.initiative({
        epics: [
          SampleObjectives.epic({
            id: 'jira',
            title: 'Jira',
            url: 'https://example.atlassian.net/browse/DL-11',
            status: 'active',
          }),
        ],
      }),
    });

    expect(mission.epicOrder[0]).toMatchObject({
      id: 'jira',
      reference: 'DL-11',
      label: 'Now',
    });
  });
});
