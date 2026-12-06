import { randomUUID } from 'node:crypto';

import type { MissionStatus } from '@good-ground-collective/agentic-communication-standards';

/** The people and service accounts in the mission tests: Ada owns two benches, and Grace owns one. */
export const missionIds = {
  ada: '00000000-0000-4000-8000-0000000000c0',
  grace: '00000000-0000-4000-8000-0000000000c1',
  deskBench: '00000000-0000-4000-8000-0000000000d1',
  spareBench: '00000000-0000-4000-8000-0000000000d2',
  graceBench: '00000000-0000-4000-8000-0000000000d3',
} as const;

/** Builds the `mission.status` envelopes the mission tests share. */
export class MissionStatusFixtures {
  static readonly SESSION = '3b7e9f20-5c4a-4d1e-8a6b-2f9c0d1e3a4b';

  /** A snapshot for `example/widgets` epic 662, emitted at `emittedAt`, unless `changes` name another repository, scope or time. */
  static message(
    changes: {
      emittedAt?: string;
      repository?: string | null;
      scopeId?: string;
      scopeKind?: 'epic' | 'initiative';
      title?: string;
    } = {},
  ): MissionStatus {
    const scopeId = changes.scopeId ?? '662';
    const scopeKind = changes.scopeKind ?? 'epic';
    const repository =
      changes.repository === null
        ? {}
        : { repository: changes.repository ?? 'example/widgets' };
    return {
      schemaVersion: '1.0',
      kind: 'mission.status',
      id: randomUUID(),
      emittedAt: changes.emittedAt ?? '2026-12-05T10:00:00Z',
      payload: {
        sessionId: MissionStatusFixtures.SESSION,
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
          complete: false,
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
