import type {
  ObjectiveNote,
  ObjectiveNotes,
} from '#lib/api/objective-notes/objective-notes-contracts.ts';

/**
 * The objective's notes, the scope they are filed under and the time Mission Control read them, or
 * `failed` when they didn't arrive.
 */
export type ObjectiveNotesState =
  | {
      status: 'loaded';
      scope: ObjectiveNotes['scope'];
      notes: ObjectiveNote[];
      readAt: ObjectiveNotes['readAt'];
    }
  | { status: 'failed' };
