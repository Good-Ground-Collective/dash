import type { MissionStatusRecord } from '#src/missions/contracts/mission-status-record.ts';
import type { missionStatusTable } from '#src/missions/repositories/mission-statuses/mission-statuses-table.ts';

type MissionStatusRow = typeof missionStatusTable.$inferSelect;

/** A mission snapshot as the table holds it. */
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
      message: row.message,
      emittedAt: row.emittedAt,
      receivedAt: row.receivedAt,
    };
  }
}
