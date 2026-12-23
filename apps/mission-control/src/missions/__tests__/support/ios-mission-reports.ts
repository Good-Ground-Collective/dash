import type { MissionStatus } from '@good-ground-collective/agentic-communication-standards';

import { MissionStatusFixtures } from '#src/missions/__tests__/support/mission-status-fixtures.ts';

type Status = MissionStatus['payload']['status'];
type Item = Status['startable'][number];
type Bucket = keyof Status['counts'];

const repository = 'example/widgets';

const reportedAt = '2026-11-26T11:59:00Z';

const buckets = [
  'startable',
  'inFlight',
  'mergeable',
  'awaitingHuman',
  'blocked',
  'done',
] as const satisfies readonly Bucket[];

/** The reports the iOS app's mission golden files are answered from. */
export class IosMissionReports {
  /** An epic mission with an item in every bucket, pull requests, a ticket waiting on a person, and a stored run. */
  static runningEpic(): MissionStatus {
    const report = MissionStatusFixtures.message({
      title: 'Mission status reports',
    });
    report.emittedAt = reportedAt;
    report.payload.status = IosMissionReports.withItems(
      report,
      IosMissionReports.everyBucket(),
    );
    report.payload.status.next = ['merge', 'start'];
    report.payload.status.run = {
      goAhead: {
        givenAt: '2026-11-26T09:30:00Z',
        trustedLogins: ['review-bot[bot]'],
        baseBranch: 'main',
        bases: MissionStatusFixtures.BASES,
        subset: null,
      },
      settled: [],
    };
    return report;
  }

  static initiative(): MissionStatus {
    const report = MissionStatusFixtures.message({
      scopeId: '4',
      scopeKind: 'initiative',
      title: 'Companion app',
    });
    report.emittedAt = reportedAt;
    report.payload.status.epicInFlight = '662';
    report.payload.status.startable = [
      IosMissionReports.item({
        id: '735',
        status: 'todo',
        action: 'start',
      }),
    ];
    return report;
  }

  /** A mission from a flight-rules newer than this server: an action, a reason code, a pull request state, a harness and an exclusion nobody lists. */
  static unknownAction(): MissionStatus {
    const report = MissionStatusFixtures.futureMessage();
    const { status } = report.payload;

    report.emittedAt = reportedAt;
    report.payload.harness = 'next-harness';
    status.startable = status.startable.map((item) => ({
      ...item,
      excludedBy: 'frozen',
      pr: IosMissionReports.pull(815, 'queued'),
      reasons: [
        { code: 'awaiting-release-window', detail: 'Opens on Monday.' },
      ],
    }));
    return report;
  }

  static complete(): MissionStatus {
    const report = MissionStatusFixtures.message();
    report.emittedAt = reportedAt;

    report.payload.status = IosMissionReports.withItems(report, {
      done: [
        IosMissionReports.item({
          id: '735',
          status: 'done',
          action: 'none',
          pr: IosMissionReports.pull(811, 'merged'),
          code: 'ticket-done',
        }),
      ],
    });
    report.payload.status.complete = true;
    report.payload.status.epicInFlight = null;
    report.payload.status.next = [];
    return report;
  }

  private static everyBucket() {
    const item = IosMissionReports.item;

    return {
      startable: [
        item({ id: '735', status: 'todo', action: 'start' }),
        item({
          id: '736',
          status: 'todo',
          action: 'none',
          excludedBy: 'subset',
        }),
      ],
      inFlight: [
        item({
          id: '737',
          status: 'in-progress',
          action: 'wait',
          pr: IosMissionReports.pull(812, 'open', true),
          code: 'checks-pending',
        }),
      ],
      mergeable: [
        item({
          id: '738',
          status: 'in-review',
          action: 'merge',
          pr: IosMissionReports.pull(813, 'open'),
          code: 'policy-ready',
        }),
      ],
      awaitingHuman: [
        item({
          id: '739',
          status: 'in-review',
          action: 'human',
          pr: IosMissionReports.pull(814, 'open'),
          code: 'unresolved-threads',
        }),
      ],
      blocked: [
        item({
          id: '740',
          status: 'todo',
          action: 'none',
          wave: 1,
          code: 'waiting-on-blocker',
        }),
      ],
      done: [
        item({
          id: '734',
          status: 'done',
          action: 'none',
          pr: IosMissionReports.pull(811, 'merged'),
          code: 'ticket-done',
        }),
      ],
    } satisfies Record<Bucket, Item[]>;
  }

  private static withItems(
    report: MissionStatus,
    items: Partial<Record<Bucket, Item[]>>,
  ): Status {
    const status: Status = { ...report.payload.status };
    for (const bucket of buckets) {
      status[bucket] = items[bucket] ?? [];
      status.counts = {
        ...status.counts,
        [bucket]: status[bucket].length,
      };
    }
    return status;
  }

  private static item(props: {
    id: string;
    status: Item['ticket']['status'];
    action: string;
    wave?: number;
    pr?: Item['pr'];
    code?: string;
    excludedBy?: string;
  }): Item {
    return {
      ticket: {
        id: props.id,
        title: `Ticket ${props.id}`,
        status: props.status,
        epicId: '662',
        repository,
      },
      repository,
      wave: props.wave ?? 0,
      action: props.action,
      pr: props.pr ?? null,
      reasons: [
        {
          code: props.code ?? 'ready-to-start',
          detail: `Why ticket ${props.id} is here.`,
        },
      ],
      excludedBy: props.excludedBy ?? null,
    };
  }

  private static pull(
    number: number,
    state: string,
    isDraft = false,
  ): NonNullable<Item['pr']> {
    return {
      number,
      url: `https://github.com/${repository}/pull/${String(number)}`,
      state,
      isDraft,
      headSha: `${String(number)}f0c2a9`,
      baseRefName: 'main',
    };
  }
}
