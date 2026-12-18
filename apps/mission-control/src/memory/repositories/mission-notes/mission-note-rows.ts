import type { MissionNoteRecord } from '#src/memory/contracts/mission-note.ts';
import type { missionNoteTable } from '#src/memory/repositories/mission-notes/mission-notes-table.ts';

/** Reads a stored note row as a note. */
export class MissionNoteRows {
  static record(row: typeof missionNoteTable.$inferSelect): MissionNoteRecord {
    return { ...row };
  }
}
