import { randomUUID } from 'node:crypto';

import type { NewMissionStop } from '#src/missions/contracts/mission-stop-record.ts';
import {
  missionIds,
  MissionStatusFixtures,
} from '#src/missions/__tests__/support/mission-status-fixtures.ts';

/** Builds the stop requests the mission tests share. */
export class MissionStopFixtures {
  /** A stop for the shared session, addressed to the desk bench, asked for by Ada at `requestedAt`, unless `changes` say otherwise. */
  static stop(
    changes: {
      reportedBy?: string;
      sessionId?: string;
      requestedByUserId?: string;
      requestedAt?: string;
    } = {},
  ): NewMissionStop {
    const id = randomUUID();
    const sessionId = changes.sessionId ?? MissionStatusFixtures.SESSION;
    const requestedAt = changes.requestedAt ?? '2026-12-05T10:10:00.000Z';
    return {
      id,
      sessionId,
      reportedBy: changes.reportedBy ?? missionIds.deskBench,
      requestedByUserId: changes.requestedByUserId ?? missionIds.ada,
      repository: 'example/widgets',
      scopeKind: 'epic',
      scopeId: '662',
      message: {
        schemaVersion: '1.0',
        kind: 'agent.stop',
        id,
        emittedAt: requestedAt,
        payload: { sessionId },
      },
      requestedAt: new Date(requestedAt),
    };
  }
}
