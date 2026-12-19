import type {
  ObjectiveNote,
  ObjectiveNotes,
} from '#lib/api/objective-notes/objective-notes-contracts.ts';

/** The objective's notes and the scope they are filed under, or `failed` when they didn't arrive. */
export type ObjectiveNotesState =
  | { status: 'loaded'; scope: ObjectiveNotes['scope']; notes: ObjectiveNote[] }
  | { status: 'failed' };
