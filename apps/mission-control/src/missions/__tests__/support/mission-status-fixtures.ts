import { randomUUID } from 'node:crypto';

import {
  type MissionStatus,
  missionStatus,
} from '@good-ground-collective/agentic-communication-standards';

/** The people and service accounts in the mission tests: Ada owns two benches, and Grace owns one. */
export const missionIds = {
  ada: '00000000-0000-4000-8000-0000000000c0',
  grace: '00000000-0000-4000-8000-0000000000c1',
  deskBench: '00000000-0000-4000-8000-0000000000d1',
  spareBench: '00000000-0000-4000-8000-0000000000d2',
  graceBench: '00000000-0000-4000-8000-0000000000d3',
  /** A workspace other than the founding one. */
  otherWorkspace: '00000000-0000-4000-8000-0000000000b1',
  /** A bench of Grace's in the other workspace. */
  elsewhereBench: '00000000-0000-4000-8000-0000000000d4',
} as const;

/** Builds the `mission.status` envelopes the mission tests share. */
export class MissionStatusFixtures {
  static readonly SESSION = '3b7e9f20-5c4a-4d1e-8a6b-2f9c0d1e3a4b';

  static readonly BASES = {
    'example/widgets': 'main',
    'example/gadgets': 'release/1.x',
  } as const;

  static readonly CANDIDATE_CLONES =
    '/Users/example/Developer/a/widgets, /Users/example/Developer/b/widgets';

  /** A snapshot for `example/widgets` epic 662, emitted at `emittedAt`, unless `changes` name another repository, scope or time. */
  static message(
    changes: {
      emittedAt?: string;
      repository?: string | null;
      scopeId?: string;
      sessionId?: string;
      scopeKind?: 'epic' | 'initiative';
      title?: string;
      complete?: boolean;
    } = {},
  ): MissionStatus {
    const scopeId = changes.scopeId ?? '662';
    const scopeKind = changes.scopeKind ?? 'epic';
    const repository =
      changes.repository === null
        ? {}
        : { repository: changes.repository ?? 'example/widgets' };
    return {
      schemaVersion: missionStatus.version,
      kind: 'mission.status',
      id: randomUUID(),
      emittedAt: changes.emittedAt ?? '2026-12-05T10:00:00Z',
      payload: {
        sessionId: changes.sessionId ?? MissionStatusFixtures.SESSION,
        harness: 'claude-code',
        ...repository,
        scope: { kind: scopeKind, id: scopeId },
        status: {
          v: 1,
          scope: {
            kind: scopeKind,
            id: scopeId,
            title: changes.title ?? 'Mission Control',
          },
          epicInFlight: scopeId,
          complete: changes.complete ?? false,
          next: ['start'],
          counts: {
            startable: 1,
            inFlight: 0,
            mergeable: 0,
            awaitingHuman: 0,
            blocked: 0,
            done: 0,
          },
          startable: [MissionStatusFixtures.startableItem(scopeId)],
          inFlight: [],
          mergeable: [],
          awaitingHuman: [],
          blocked: [],
          done: [],
          cycles: [],
          crossEpicEdges: [],
          warnings: [],
        },
      },
    };
  }

  /** A snapshot whose only item has an action this version does not list and a qualified 200-character ticket id, in an epic whose id is qualified too. */
  static futureMessage(): MissionStatus {
    const report = MissionStatusFixtures.message();
    const { status } = report.payload;
    const qualified = `${'o'.repeat(39)}/${'r'.repeat(100)}#${'9'.repeat(59)}`;
    const item = status.startable[0]!;

    status.next = ['abandon'];
    status.epicInFlight = qualified;
    status.startable = [
      {
        ...item,
        action: 'abandon',
        ticket: { ...item.ticket, id: qualified, epicId: qualified },
      },
    ];
    return report;
  }

  /** What flight-rules prints for `report`: its status with the `excludedBy` and `ticket.repository` on each item and a stored `run` that names a base for two repositories. */
  static asPrinted(report: MissionStatus) {
    const { status } = report.payload;

    return {
      ...report,
      payload: {
        ...report.payload,
        status: {
          ...status,
          startable: status.startable.map((item) => ({
            ...item,
            ticket: { ...item.ticket, repository: 'example/widgets' },
            excludedBy: null,
          })),
          run: {
            goAhead: {
              givenAt: '2026-12-10T09:30:00Z',
              trustedLogins: ['review-bot[bot]'],
              baseBranch: 'main',
              bases: MissionStatusFixtures.BASES,
              subset: null,
            },
            settled: [],
          },
        },
      },
    };
  }

  /** What flight-rules 3.47 prints for `report` when its repository has two local clones: the candidate paths in the reason detail, the repository warning and a top-level warning, and a `clonePath` on the item and the repository entry. */
  static asPrintedWithAmbiguousClone(report: MissionStatus) {
    const { status } = report.payload;
    const detail = `example/widgets has no single local clone: ${MissionStatusFixtures.CANDIDATE_CLONES}`;

    return {
      ...report,
      payload: {
        ...report.payload,
        status: {
          ...status,
          startable: status.startable.map((item) => ({
            ...item,
            repository: 'example/widgets',
            clonePath: '/Users/example/Developer/c/widgets',
            reasons: [{ code: 'repository-ambiguous-clone', detail }],
          })),
          repositories: [
            {
              repository: 'example/widgets',
              clonePath: '/Users/example/Developer/c/widgets',
              signals: 'unread',
              policyMode: null,
              warning: detail,
            },
          ],
          warnings: [
            'could not look for a clone of example/api: open /Users/example/gone',
          ],
        },
      },
    };
  }

  private static startableItem(
    epicId: string,
  ): MissionStatus['payload']['status']['startable'][number] {
    return {
      ticket: {
        id: '735',
        title: 'Accept mission status reports',
        status: 'todo',
        epicId,
      },
      wave: 0,
      action: 'start',
      pr: null,
      reasons: [{ code: 'deps-done', detail: 'Every blocker is done.' }],
    };
  }
}
