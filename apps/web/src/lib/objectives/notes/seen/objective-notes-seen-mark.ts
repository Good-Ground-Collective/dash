import { ObjectiveNoteArea } from '#lib/objectives/notes/objective-note-area.ts';
import type { ObjectiveNotesState } from '#lib/objectives/notes/objective-notes-state.ts';

/**
 * Tells Mission Control that the owner has the objective's notes in front of them. Only the
 * rendered Notes section does it, so a hover preload or an objective that didn't load never counts
 * as reading. The mark carries the time Mission Control read the notes, so a note that arrived
 * after the read stays new, and it is held back while the area filter hides a new note.
 */
export class ObjectiveNotesSeenMark {
  /** The page's own `markNotesSeen` form action, posted the way the form enhancer would. */
  static readonly ACTION = '?/markNotesSeen';

  /**
   * Whether the notes are loaded, include one the owner hasn't seen yet, and the area filter hides
   * none of the new ones.
   */
  static isDue(props: {
    notes: ObjectiveNotesState;
    area: string | null;
  }): boolean {
    const { notes, area } = props;
    if (notes.status !== 'loaded') return false;
    const shown = new Set(
      ObjectiveNoteArea.narrow({ notes: notes.notes, area }).map(
        ({ noteId }) => noteId,
      ),
    );
    const fresh = notes.notes.filter(({ isNew }) => isNew);
    return fresh.length > 0 && fresh.every(({ noteId }) => shown.has(noteId));
  }

  /**
   * Posts the mark, with the time the notes were read, when it is due; a failed post is left for
   * the next visit. Reports if posted.
   */
  static async postIfDue(props: {
    notes: ObjectiveNotesState;
    area: string | null;
    fetch: typeof fetch;
  }): Promise<boolean> {
    const { notes, area } = props;
    if (
      notes.status !== 'loaded' ||
      !ObjectiveNotesSeenMark.isDue({ notes, area })
    ) {
      return false;
    }
    try {
      const body = new FormData();
      body.set('readAt', notes.readAt);
      await props.fetch(ObjectiveNotesSeenMark.ACTION, {
        method: 'POST',
        body,
        headers: { 'x-sveltekit-action': 'true' },
      });
      return true;
    } catch {
      return false;
    }
  }
}
