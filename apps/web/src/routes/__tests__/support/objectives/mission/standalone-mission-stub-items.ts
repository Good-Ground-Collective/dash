import {
  MissionStubItems,
  type StubMissionBuckets,
} from './mission-stub-items.ts';

/** The tickets of the mission over the Jira epic that stands alone, `DL-12`. */
export class StandaloneMissionStubItems {
  static of(): StubMissionBuckets {
    const item = (props: Parameters<typeof MissionStubItems.item>[0]) =>
      MissionStubItems.item({ ...props, epicId: 'DL-12' });
    return {
      startable: [],
      inFlight: [
        item({
          id: 'DL-24',
          title: 'Import the welcome checklist',
          wave: 1,
          status: 'in-progress',
        }),
      ],
      mergeable: [],
      awaitingHuman: [],
      blocked: [
        item({
          id: 'DL-25',
          title: 'Retire the paper form',
          wave: 2,
          reasons: [
            { code: 'waiting-on-blocker', detail: 'Waiting on DL-24.' },
          ],
        }),
      ],
      done: [
        item({ id: 'DL-23', title: 'Loose child', wave: 0, status: 'done' }),
      ],
    };
  }
}
