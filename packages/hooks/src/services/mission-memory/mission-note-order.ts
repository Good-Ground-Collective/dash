import type { MissionMemory } from '@good-ground-collective/agentic-communication-standards';

import type { MissionNote } from '#src/services/mission-memory/mission-note.js';

const kindOrder: MissionNote['kind'][] = [
  'handoff',
  'decision',
  'problem',
  'observation',
];

/** Which of a mission's notes are still current, and the order they are told in. */
export class MissionNoteOrder {
  /**
   * The newest handoff, then the decisions that no later decision replaces, then the problems
   * still open, then the observations. A handoff filed under the mission's own scope is preferred
   * to one of its initiative. Within a kind the notes filed under the mission's own scope come
   * first, and the newest come before the older.
   */
  static current(memory: MissionMemory): MissionNote[] {
    const replaced = new Set(
      memory.notes.flatMap((note) =>
        'replaces' in note && note.replaces !== undefined
          ? [note.replaces]
          : [],
      ),
    );
    const ownScope = (note: MissionNote): number =>
      note.scope.kind === memory.scope.kind &&
      note.scope.repository === memory.scope.repository &&
      note.scope.id === memory.scope.id
        ? 0
        : 1;

    const newestFirst = (a: MissionNote, b: MissionNote): number =>
      ownScope(a) - ownScope(b) || b.writtenAt.localeCompare(a.writtenAt);
    const handoff = memory.notes
      .filter((note) => note.kind === 'handoff')
      .sort(newestFirst)[0];

    return memory.notes
      .filter(
        (note) =>
          !replaced.has(note.noteId) &&
          !(note.kind === 'problem' && note.fixed) &&
          (note.kind !== 'handoff' || note === handoff),
      )
      .sort(
        (a, b) =>
          kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) ||
          newestFirst(a, b),
      );
  }
}
