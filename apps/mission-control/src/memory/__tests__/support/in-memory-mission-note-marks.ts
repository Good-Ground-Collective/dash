import type { MissionNoteMarkRecord } from '#src/memory/contracts/mission-note-mark.ts';
import type { MissionNoteKey } from '#src/memory/contracts/mission-note.ts';
import type { MissionNoteMarkRepository } from '#src/memory/repositories/mission-note-marks/mission-note-mark-repository.ts';

/** Mission note marks held in memory, with the same rules as the Postgres repository. */
export class InMemoryMissionNoteMarks implements MissionNoteMarkRepository {
  private readonly marks = new Map<string, MissionNoteMarkRecord>();

  async recordResume(props: { key: MissionNoteKey; at: Date }): Promise<void> {
    const mark = this.marks.get(InMemoryMissionNoteMarks.addressOf(props.key));
    this.marks.set(InMemoryMissionNoteMarks.addressOf(props.key), {
      resumedAt: props.at,
      seenAt: mark?.seenAt ?? null,
    });
  }

  async recordSeen(props: { key: MissionNoteKey; at: Date }): Promise<void> {
    const mark = this.marks.get(InMemoryMissionNoteMarks.addressOf(props.key));
    this.marks.set(InMemoryMissionNoteMarks.addressOf(props.key), {
      resumedAt: mark?.resumedAt ?? null,
      seenAt:
        mark?.seenAt != null && mark.seenAt > props.at ? mark.seenAt : props.at,
    });
  }

  async find(key: MissionNoteKey): Promise<MissionNoteMarkRecord | null> {
    const mark = this.marks.get(InMemoryMissionNoteMarks.addressOf(key));
    return mark === undefined ? null : { ...mark };
  }

  private static addressOf(key: MissionNoteKey): string {
    return JSON.stringify([
      key.ownerUserId,
      key.repository,
      key.scopeKind,
      key.scopeId,
    ]);
  }
}
