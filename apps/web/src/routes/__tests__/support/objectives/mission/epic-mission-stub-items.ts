import {
  MissionStubItems,
  type StubMissionBuckets,
  type StubMissionItem,
} from './mission-stub-items.ts';

/** The tickets of the stub's mission over the passkeys epic, by scenario. */
export class EpicMissionStubItems {
  static of(scenario: string): StubMissionBuckets {
    const none: StubMissionBuckets = {
      startable: [],
      inFlight: [],
      mergeable: [],
      awaitingHuman: [],
      blocked: [],
      done: EpicMissionStubItems.doneItems(),
    };
    if (scenario === 'complete') return none;
    const waiting = {
      ...none,
      awaitingHuman: [EpicMissionStubItems.heldItem()],
      blocked: [EpicMissionStubItems.blockedItem()],
    };
    if (scenario === 'waiting') return waiting;
    if (scenario === 'unlisted') {
      return { ...waiting, inFlight: [MissionStubItems.unlisted()] };
    }
    return { ...waiting, ...EpicMissionStubItems.workingItems() };
  }

  private static workingItems(): Pick<
    StubMissionBuckets,
    'startable' | 'inFlight' | 'mergeable'
  > {
    return {
      startable: [
        MissionStubItems.item({
          id: '47',
          title: 'Retry failed uploads with backoff',
          wave: 1,
          action: 'start',
          reasons: [
            { code: 'ready-to-start', detail: 'Every blocker is done.' },
          ],
        }),
      ],
      inFlight: [
        MissionStubItems.item({
          id: '46',
          title: 'Show pending changes in the banner',
          wave: 1,
          status: 'in-review',
          action: 'remediate',
          pr: 65,
          draft: true,
          reasons: [{ code: 'checks-failed', detail: 'The lint job failed.' }],
        }),
      ],
      mergeable: [
        MissionStubItems.item({
          id: '44',
          title: 'Persist the queue across restarts',
          wave: 1,
          status: 'in-review',
          action: 'merge',
          pr: 63,
          reasons: [{ code: 'policy-ready', detail: 'Approved and green.' }],
        }),
      ],
    };
  }

  private static heldItem(): StubMissionItem {
    return MissionStubItems.item({
      id: '45',
      title: 'Conflict rules for offline edits',
      wave: 1,
      status: 'in-review',
      action: 'human',
      pr: 64,
      reasons: [
        { code: 'verdict-not-approved', detail: 'A person has to pick.' },
        { code: 'reviewer-usage-limit', detail: 'resets 07:00 UTC' },
      ],
    });
  }

  private static blockedItem(): StubMissionItem {
    return MissionStubItems.item({
      id: '48',
      title: 'Drain the queue on reconnect',
      wave: 2,
      reasons: [{ code: 'waiting-on-blocker', detail: 'Waiting on 47.' }],
    });
  }

  private static doneItems(): StubMissionItem[] {
    return [
      MissionStubItems.item({
        id: '40',
        title: 'Spike: local store choice',
        wave: 0,
        status: 'done',
        pr: 58,
        state: 'merged',
      }),
      MissionStubItems.item({
        id: '42',
        title: 'Queue table and migrations',
        wave: 0,
        status: 'done',
        pr: 59,
        state: 'merged',
      }),
    ];
  }
}
