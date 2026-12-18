import {
  type MissionMemory,
  type MissionScopeKeyValue,
  missionMemory,
} from '@good-ground-collective/agentic-communication-standards';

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
      notes: props.notes.map((note) => ({
        ...note.fields,
        noteId: note.id,
        kind: note.kind,
        scope: {
          repository: note.repository,
          kind: note.scopeKind,
          id: note.scopeId,
        },
        ticket: note.ticketRef,
        writtenAt: note.writtenAt.toISOString(),
        editedAt: note.editedAt?.toISOString() ?? null,
        author: note.author,
      })),
    });
  }
}
