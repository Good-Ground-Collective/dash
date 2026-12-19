import type { ObjectiveNotesState } from '#lib/objectives/notes/objective-notes-state.ts';

/**
 * Tells Mission Control that the owner has the objective's notes in front of them. Only the
 * rendered Notes section does it, so a hover preload or an objective that didn't load never counts
 * as reading.
 */
export class ObjectiveNotesSeenMark {
  /** The page's own `markNotesSeen` form action, posted the way the form enhancer would. */
  static readonly ACTION = '?/markNotesSeen';

  /** Whether shown notes include one the owner hasn't seen yet. */
  static isDue(notes: ObjectiveNotesState): boolean {
    return notes.status === 'loaded' && notes.notes.some(({ isNew }) => isNew);
  }

  /** Posts the mark when it is due; a failed post is left for the next visit. Reports if posted. */
  static async postIfDue(props: {
    notes: ObjectiveNotesState;
    fetch: typeof fetch;
  }): Promise<boolean> {
    if (!ObjectiveNotesSeenMark.isDue(props.notes)) return false;
    try {
      await props.fetch(ObjectiveNotesSeenMark.ACTION, {
        method: 'POST',
        body: new FormData(),
        headers: { 'x-sveltekit-action': 'true' },
      });
      return true;
    } catch {
      return false;
    }
  }
}
