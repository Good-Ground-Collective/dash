import type {
  MissionItem,
  ObjectiveMissionReport,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';

type Status = ObjectiveMissionReport['status'];

/** Mission snapshots as Mission Control sends them, with only what a test cares about spelled out. */
export class SampleMissions {
  static item(props: {
    id: string;
    epicId?: string;
    title?: string;
    wave?: number;
    status?: MissionItem['ticket']['status'];
    action?: MissionItem['action'];
    pr?: Partial<NonNullable<MissionItem['pr']>> & { number: number };
    reasons?: MissionItem['reasons'];
  }): MissionItem {
    return {
      ticket: {
        id: props.id,
        title: props.title ?? `Ticket ${props.id}`,
        status: props.status ?? 'todo',
        epicId: props.epicId ?? '41',
      },
      wave: props.wave ?? 1,
      action: props.action ?? 'none',
      pr:
        props.pr === undefined
          ? null
          : {
              url: `https://github.com/orchard/sync/pull/${String(props.pr.number)}`,
              state: 'open',
              isDraft: false,
              headSha: 'abc123def4567890abc123def4567890abc12345',
              baseRefName: 'main',
              ...props.pr,
            },
      reasons: props.reasons ?? [],
    };
  }

  /** Orchard's sync queue epic, mid-run: wave 0 merged, wave 1 in review and startable, wave 2 waiting on a decision, wave 3 blocked. */
  static running(overrides: Partial<Status> = {}): ObjectiveMissionReport {
    const startable = [SampleMissions.startable()];
    const inFlight = [SampleMissions.inFlight()];
    const mergeable = [SampleMissions.mergeable()];
    const awaitingHuman = [SampleMissions.awaitingHuman()];
    const blocked = [SampleMissions.blocked()];
    const done = SampleMissions.done();

    return {
      sessionId: '3b7e9f20-5c4a-4d1e-8a6b-2f9c0d1e3a4b',
      harness: 'claude-code',
      repository: 'orchard/sync',
      reportedAt: new Date('2026-12-05T10:00:00Z'),
      receivedAt: new Date('2026-12-05T10:00:05Z'),
      stop: null,
      coveredBy: null,
      status: {
        v: 1,
        scope: { kind: 'epic', id: '41', title: 'Sync queue' },
        epicInFlight: '41',
        complete: false,
        next: ['start', 'merge', 'remediate'],
        counts: {
          startable: startable.length,
          inFlight: inFlight.length,
          mergeable: mergeable.length,
          awaitingHuman: awaitingHuman.length,
          blocked: blocked.length,
          done: done.length,
        },
        startable,
        inFlight,
        mergeable,
        awaitingHuman,
        blocked,
        done,
        cycles: [],
        crossEpicEdges: [],
        warnings: [],
        ...overrides,
      },
    };
  }

  /**
   * Orchard's Launch initiative mid-run: epic 10 done, epic 11 in flight (a done ticket, one in review and one blocked),
   * epics 12 and 13 not started, and epic 99, which Dash does not list under the initiative, holding one startable ticket.
   */
  static initiative(): ObjectiveMissionReport {
    const base = SampleMissions.running();
    const startable = [
      SampleMissions.item({ id: '990', epicId: '99', action: 'start' }),
    ];
    const mergeable = [
      SampleMissions.item({
        id: '111',
        epicId: '11',
        wave: 1,
        status: 'in-review',
        action: 'merge',
        pr: { number: 211 },
        reasons: [{ code: 'policy-ready', detail: 'Approved and green.' }],
      }),
    ];
    const blocked = [
      SampleMissions.item({ id: '112', epicId: '11', wave: 2 }),
      SampleMissions.item({ id: '120', epicId: '12', wave: 0 }),
      SampleMissions.item({ id: '130', epicId: '13', wave: 0 }),
    ];
    const done = SampleMissions.initiativeDone();

    return {
      ...base,
      repository: null,
      status: {
        ...base.status,
        scope: { kind: 'initiative', id: '4', title: 'Launch' },
        epicInFlight: '11',
        next: ['merge', 'start'],
        counts: {
          startable: startable.length,
          inFlight: 0,
          mergeable: mergeable.length,
          awaitingHuman: 0,
          blocked: blocked.length,
          done: done.length,
        },
        startable,
        inFlight: [],
        mergeable,
        awaitingHuman: [],
        blocked,
        done,
      },
    };
  }

  private static startable(): MissionItem {
    return SampleMissions.item({
      id: '47',
      title: 'Retry failed uploads with backoff',
      wave: 1,
      action: 'start',
      reasons: [{ code: 'ready-to-start', detail: 'Every blocker is done.' }],
    });
  }

  private static inFlight(): MissionItem {
    return SampleMissions.item({
      id: '46',
      title: 'Show pending changes in the banner',
      wave: 1,
      status: 'in-review',
      action: 'remediate',
      pr: { number: 65, isDraft: true },
      reasons: [{ code: 'checks-failed', detail: 'The lint job failed.' }],
    });
  }

  private static mergeable(): MissionItem {
    return SampleMissions.item({
      id: '44',
      title: 'Persist the queue across restarts',
      wave: 1,
      status: 'in-review',
      action: 'merge',
      pr: { number: 63 },
      reasons: [{ code: 'policy-ready', detail: 'Approved and green.' }],
    });
  }

  private static awaitingHuman(): MissionItem {
    return SampleMissions.item({
      id: '45',
      title: 'Conflict rules for offline edits',
      wave: 2,
      status: 'in-review',
      action: 'human',
      pr: { number: 64 },
      reasons: [
        { code: 'verdict-not-approved', detail: 'A person has to pick.' },
      ],
    });
  }

  private static blocked(): MissionItem {
    return SampleMissions.item({
      id: '48',
      title: 'Drain the queue on reconnect',
      wave: 3,
      reasons: [{ code: 'waiting-on-blocker', detail: 'Waiting on 47.' }],
    });
  }

  private static initiativeDone(): MissionItem[] {
    const merged = (id: string, epicId: string, number: number) =>
      SampleMissions.item({
        id,
        epicId,
        wave: 0,
        status: 'done',
        pr: { number, state: 'merged' },
      });
    return [
      merged('100', '10', 200),
      merged('101', '10', 201),
      merged('110', '11', 210),
    ];
  }

  private static done(): MissionItem[] {
    return [
      SampleMissions.item({
        id: '40',
        title: 'Spike: local store choice',
        wave: 0,
        status: 'done',
        pr: { number: 58, state: 'merged' },
      }),
      SampleMissions.item({
        id: '42',
        title: 'Queue table and migrations',
        wave: 0,
        status: 'done',
        pr: { number: 59, state: 'merged' },
      }),
    ];
  }
}
