import type { PersonName } from '#src/auth/contracts/person-name.ts';
import type { MissionNoteMarkRecord } from '#src/memory/contracts/mission-note-mark.ts';
import type { MissionNoteRecord } from '#src/memory/contracts/mission-note.ts';
import {
  type ObjectiveNote,
  objectiveNoteSchema,
} from '#src/memory/contracts/objective-note.ts';
import { MissionMemoryNotes } from '#src/memory/services/mission-recall/mission-memory-notes.ts';

/** Turns stored notes into what the objective page reads. */
export class ObjectiveNoteViews {
  /** One `mission-memory` note per record of `records`, in their order, each with the note that replaced it, found among `records`, and whether it is new against `mark`, and for an `owner` author who of `people` answered. A decision or problem carries `replaces` when another of `records` was replaced by it. */
  static of(props: {
    records: MissionNoteRecord[];
    mark: MissionNoteMarkRecord | null;
    people: ReadonlyMap<string, PersonName>;
  }): ObjectiveNote[] {
    const byId = new Map(props.records.map((record) => [record.id, record]));

    return props.records.map((record) => {
      const replacing =
        record.replacedBy === null ? undefined : byId.get(record.replacedBy);
      return objectiveNoteSchema.parse({
        ...MissionMemoryNotes.note({
          record,
          replaces: ObjectiveNoteViews.replaces({
            record,
            records: props.records,
          }),
        }),
        answeredBy: ObjectiveNoteViews.answeredBy({
          record,
          people: props.people,
        }),
        replacedBy:
          replacing === undefined
            ? null
            : {
                ...MissionMemoryNotes.note({ record: replacing }),
                answeredBy: ObjectiveNoteViews.answeredBy({
                  record: replacing,
                  people: props.people,
                }),
              },
        isNew: ObjectiveNoteViews.isNew({ record, mark: props.mark }),
      });
    });
  }

  /** Whether Mission Control received the note at or after the mission's last resume and after the reader last saw the notes. The agent's own clock plays no part. A mission that never resumed has no new notes. */
  static isNew(props: {
    record: MissionNoteRecord;
    mark: MissionNoteMarkRecord | null;
  }): boolean {
    const { record, mark } = props;
    if (mark === null || mark.resumedAt === null) {
      return false;
    }
    return (
      record.receivedAt >= mark.resumedAt &&
      (mark.seenAt === null || record.receivedAt > mark.seenAt)
    );
  }

  private static answeredBy(props: {
    record: MissionNoteRecord;
    people: ReadonlyMap<string, PersonName>;
  }): PersonName | null {
    const { author, ownerUserId } = props.record;
    return author.kind !== 'owner' || ownerUserId === null
      ? null
      : (props.people.get(ownerUserId) ?? null);
  }

  private static replaces(props: {
    record: MissionNoteRecord;
    records: MissionNoteRecord[];
  }): string | undefined {
    const { record } = props;
    if (record.kind !== 'decision' && record.kind !== 'problem') {
      return undefined;
    }
    return props.records.find(
      (other) => other.replacedBy === record.id && other.kind === record.kind,
    )?.id;
  }
}
