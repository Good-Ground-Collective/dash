import { describe, expect, it } from 'vitest';
import type {
  ObjectiveMissionRead,
  ObjectiveMissionReport,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { objectiveMissionResponseSchema } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type { EpicObjective } from '#lib/api/objectives-contracts.ts';
import type { TaskState } from '#lib/api/tasks/task-contracts.ts';
import { SampleMissionChats } from '#lib/objectives/__tests__/support/sample-mission-chats.ts';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import {
  type MissionStartParent,
  MissionStartOffers,
} from '#lib/objectives/mission-start/mission-start-offers.ts';

/** A minute after the sample snapshot was received. */
const now = new Date('2026-12-05T10:01:05Z');

const noMissionRead: ObjectiveMissionRead = {
  mission: null,
  missionChat: null,
};

/** The offer for one epic in `orchard/sync`, whose default branch is `trunk`. */
class Offers {
  static of(props: {
    status?: EpicObjective['status'];
    mission?: ObjectiveMissionRead | null;
    parents?: MissionStartParent[];
  }) {
    return MissionStartOffers.of({
      objective: Offers.epic(props.status ?? 'active'),
      parents: props.parents ?? [],
      mission: props.mission === undefined ? noMissionRead : props.mission,
      benches: null,
      now,
      reads: {
        agents: null,
        tokens: null,
        connect: {
          account: null,
          connections: [
            {
              suspended: false,
              repositories: [
                {
                  fullName: 'orchard/sync',
                  defaultBranch: 'trunk',
                  archived: false,
                },
              ],
            },
          ],
        },
      },
    });
  }

  /** What an initiative's own mission read answers while a mission runs over it, as changed. */
  static initiativeMission(
    props: {
      receivedAt?: Date;
      run?: null;
      stop?: ObjectiveMissionReport['stop'];
      chat?: TaskState;
      complete?: boolean;
    } = {},
  ): ObjectiveMissionRead {
    const report = SampleMissions.running();
    return objectiveMissionResponseSchema.parse({
      mission: {
        ...report,
        receivedAt: props.receivedAt ?? report.receivedAt,
        stop: props.stop ?? null,
        status: {
          ...report.status,
          complete: props.complete ?? false,
          scope: { kind: 'initiative', id: '1', title: 'Launch' },
          run:
            props.run === null
              ? null
              : {
                  goAhead: {
                    givenAt: '2026-12-05T08:00:00Z',
                    trustedLogins: [],
                    baseBranch: 'main',
                    bases: {},
                    subset: null,
                  },
                  settled: [],
                },
        },
      },
      missionChat:
        props.chat === undefined ? null : SampleMissionChats.in(props.chat),
    });
  }

  private static epic(status: EpicObjective['status']): EpicObjective {
    // SAFETY: the offer reads only id, connectionId, title, url, provider and status of an epic.
    return {
      id: 'E_1',
      connectionId: 'github-orchard',
      title: 'Sync queue',
      url: 'https://github.com/Orchard/Sync/issues/41',
      provider: 'github',
      status,
    } as EpicObjective;
  }
}

describe('MissionStartOffers.of', () => {
  it('branches an epic from its repository’s default branch', () => {
    expect(Offers.of({})?.baseBranch).toBe('trunk');
  });

  it('names the connection the objective is read through', () => {
    expect(Offers.of({})?.connectionId).toBe('github-orchard');
  });

  it('offers each connected repository with its default branch to a picker', () => {
    expect(Offers.of({})?.repositories).toEqual([
      { fullName: 'orchard/sync', defaultBranch: 'trunk' },
    ]);
  });

  it('offers nothing for a done objective', () => {
    expect(Offers.of({ status: 'done' })).toBeNull();
  });

  it('offers nothing when the mission read failed', () => {
    expect(Offers.of({ mission: null })).toBeNull();
  });
});

describe('MissionStartOffers.of on an objective with a mission chat', () => {
  const offered = (state: TaskState) =>
    Offers.of({
      mission: objectiveMissionResponseSchema.parse({
        mission: null,
        missionChat: SampleMissionChats.in(state),
      }),
    });

  it.each(['done', 'failed', 'cancelled'] as const)(
    'offers a mission again once the chat is %s',
    (state) => {
      expect(offered(state)).not.toBeNull();
    },
  );

  it.each(['queued', 'running', 'waiting_on_you', 'resumable'] as const)(
    'offers nothing while the chat is %s',
    (state) => {
      expect(offered(state)).toBeNull();
    },
  );
});

describe('MissionStartOffers.of on an epic in an initiative', () => {
  it.each([
    { covering: 'a running snapshot', mission: Offers.initiativeMission() },
    {
      covering: 'an unended mission chat',
      mission: objectiveMissionResponseSchema.parse({
        mission: null,
        missionChat: SampleMissionChats.in('running'),
      }),
    },
    { covering: 'a mission read that failed', mission: null },
  ])('offers nothing on an epic whose initiative has $covering', (parent) => {
    const parents = [{ title: 'Launch', mission: parent.mission }];

    expect(Offers.of({ parents })).toBeNull();
  });

  it.each([
    {
      parent: 'a run last heard from 30 days ago',
      mission: Offers.initiativeMission({
        receivedAt: new Date('2026-11-05T10:00:05Z'),
      }),
    },
    {
      parent: 'a run handed a stop',
      mission: Offers.initiativeMission({
        stop: {
          requestedAt: new Date('2026-12-05T10:00:00Z'),
          deliveredAt: new Date('2026-12-05T10:00:30Z'),
          expiredAt: null,
        },
      }),
    },
    {
      parent: 'a failed mission chat and a run last heard from 30 days ago',
      mission: Offers.initiativeMission({
        chat: 'failed',
        receivedAt: new Date('2026-11-05T10:00:05Z'),
      }),
    },
    {
      parent: 'a snapshot without the go-ahead',
      mission: Offers.initiativeMission({ run: null }),
    },
  ])('offers a mission on an epic whose initiative has $parent', (parent) => {
    const parents = [{ title: 'Launch', mission: parent.mission }];

    expect(Offers.of({ parents })?.initiativeTitle).toBe('Launch');
  });

  it('names the initiative of an epic no initiative mission covers', () => {
    const parents = [{ title: 'Launch', mission: noMissionRead }];

    expect(Offers.of({ parents })?.initiativeTitle).toBe('Launch');
  });
});

describe('MissionStartOffers.of on an epic under a running initiative mission', () => {
  it.each(['done', 'failed', 'cancelled'] as const)(
    'offers nothing on an epic whose initiative run is live though its chat is %s',
    (chat) => {
      const mission = Offers.initiativeMission({ chat });

      expect(Offers.of({ parents: [{ title: 'Launch', mission }] })).toBeNull();
    },
  );

  it('offers nothing on an epic whose initiative run waits on a stop not yet delivered', () => {
    const mission = Offers.initiativeMission({
      stop: {
        requestedAt: new Date('2026-12-05T10:00:00Z'),
        deliveredAt: null,
        expiredAt: null,
      },
    });

    expect(Offers.of({ parents: [{ title: 'Launch', mission }] })).toBeNull();
  });
});

describe('MissionStartOffers.of on an objective with its own snapshot', () => {
  /** The epic's own mission read, its snapshot scoped to `kind`. */
  const own = (
    kind: 'initiative' | 'epic',
    props: Parameters<typeof Offers.initiativeMission>[0] = {},
  ): ObjectiveMissionRead => {
    const read = Offers.initiativeMission(props);
    const report = read.mission;
    if (report === null) return read;
    const scope = { ...report.status.scope, kind };
    return {
      ...read,
      mission: { ...report, status: { ...report.status, scope } },
    };
  };

  it('offers nothing while the run is live', () => {
    expect(Offers.of({ mission: own('epic') })).toBeNull();
  });

  it.each([
    {
      snapshot: 'a run handed a stop',
      mission: own('epic', {
        stop: {
          requestedAt: new Date('2026-12-05T10:00:00Z'),
          deliveredAt: new Date('2026-12-05T10:00:30Z'),
          expiredAt: null,
        },
      }),
    },
    {
      snapshot: 'a silent run',
      mission: own('epic', {
        receivedAt: new Date('2026-11-05T10:00:05Z'),
      }),
    },
    {
      snapshot: 'a finished run',
      mission: own('epic', { complete: true }),
    },
    { snapshot: 'a live run over another scope', mission: own('initiative') },
  ])('offers a mission with $snapshot', ({ mission }) => {
    expect(Offers.of({ mission })).not.toBeNull();
  });
});
