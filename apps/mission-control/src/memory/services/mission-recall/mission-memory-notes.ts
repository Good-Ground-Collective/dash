import {
  type MissionMemory,
  type MissionScopeKeyValue,
  missionMemory,
} from '@good-ground-collective/agentic-communication-standards';

import {
  type MissionMemoryNote,
  missionMemoryNoteSchema,
} from '#src/memory/contracts/mission-memory-note.ts';
import type { MissionNoteRecord } from '#src/memory/contracts/mission-note.ts';

/** Turns stored notes into the `mission-memory` the bench copies. */
export class MissionMemoryNotes {
  /** The contract for `scope` holding `notes` in the order given. Each note carries the scope it is filed under. */
  static of(props: {
    scope: MissionScopeKeyValue;
    notes: readonly MissionNoteRecord[];
  }): MissionMemory {
    return missionMemory.schema.parse({
      scope: props.scope,
      notes: props.notes.map((note) =>
        MissionMemoryNotes.note({ record: note }),
      ),
    });
  }

  /** The note as the contract keeps it, carrying `replaces` when the note has an earlier one it took the place of. */
  static note(props: {
    record: MissionNoteRecord;
    replaces?: string | undefined;
  }): MissionMemoryNote {
    const { record } = props;
    const note = {
      ...record.fields,
      noteId: record.id,
      kind: record.kind,
      scope: {
        repository: record.repository,
        kind: record.scopeKind,
        id: record.scopeId,
      },
      ticket: record.ticketRef,
      writtenAt: record.writtenAt.toISOString(),
      editedAt: record.editedAt?.toISOString() ?? null,
      author: record.author,
    };
    if (props.replaces !== undefined) {
      return missionMemoryNoteSchema.parse({
        ...note,
        replaces: props.replaces,
      });
    }
    return missionMemoryNoteSchema.parse(note);
  }
}
