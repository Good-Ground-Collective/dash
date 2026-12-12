import { missionLocalPathRedactor } from '@good-ground-collective/agentic-communication-standards';

import type { MissionStatusRecord } from '#src/missions/contracts/mission-status-record.ts';
import type { missionStatusTable } from '#src/missions/repositories/mission-statuses/mission-statuses-table.ts';

type MissionStatusRow = typeof missionStatusTable.$inferSelect;

/** A mission snapshot as the table holds it. Every read goes through `record`, which redacts local paths again, so a row stored before ingest redacted them reads back clean. */
export class MissionStatusRows {
  static record(row: MissionStatusRow): MissionStatusRecord {
    return {
      id: row.id,
      ownerUserId: row.ownerUserId,
      reportedBy: row.reportedBy,
      repository: row.repository,
      scopeKind: row.scopeKind,
      scopeId: row.scopeId,
      sessionId: row.sessionId,
      harness: row.harness,
      message: {
        ...row.message,
        payload: {
          ...row.message.payload,
          status: missionLocalPathRedactor.redactStatus(
            row.message.payload.status,
          ),
        },
      },
      emittedAt: row.emittedAt,
      receivedAt: row.receivedAt,
    };
  }
}
