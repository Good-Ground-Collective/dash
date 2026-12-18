import type { MissionNoteMarkRecord } from '#src/memory/contracts/mission-note-mark.ts';
import type { MissionNoteRecord } from '#src/memory/contracts/mission-note.ts';
import type { ObjectiveNote } from '#src/memory/contracts/objective-note.ts';

/** Turns stored notes into what the objective page reads. */
export class ObjectiveNoteViews {
  /** One view per note of `records`, in their order, each with the note that replaced it, found among `records`, and whether it is new against `mark`. */
  static of(props: {
    records: MissionNoteRecord[];
    mark: MissionNoteMarkRecord | null;
  }): ObjectiveNote[] {
    const byId = new Map(props.records.map((record) => [record.id, record]));

    return props.records.map((record) => {
      const replacing =
        record.replacedBy === null ? undefined : byId.get(record.replacedBy);
      return {
        ...ObjectiveNoteViews.replacing(record),
        ticket: record.ticketRef,
        editedAt: record.editedAt?.toISOString() ?? null,
        replacedBy:
          replacing === undefined
            ? null
            : ObjectiveNoteViews.replacing(replacing),
        isNew: ObjectiveNoteViews.isNew({ record, mark: props.mark }),
      };
    });
  }

  /** Whether the note was written at or after the mission's last resume and after the owner last saw the notes. A mission that never resumed has no new notes. */
  static isNew(props: {
    record: MissionNoteRecord;
    mark: MissionNoteMarkRecord | null;
  }): boolean {
    const { record, mark } = props;
    if (mark === null || mark.resumedAt === null) {
      return false;
    }
    return (
      record.writtenAt >= mark.resumedAt &&
      (mark.seenAt === null || record.writtenAt > mark.seenAt)
    );
  }

  private static replacing(record: MissionNoteRecord) {
    return {
      noteId: record.id,
      kind: record.kind,
      writtenAt: record.writtenAt.toISOString(),
      author: record.author,
      fields: record.fields,
    };
  }
}
