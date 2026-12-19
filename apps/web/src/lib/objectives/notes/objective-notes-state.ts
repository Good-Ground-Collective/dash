import type { ObjectiveNote } from '#lib/api/objective-notes/objective-notes-contracts.ts';

/** The objective's notes, or `failed` when Mission Control didn't send them. */
export type ObjectiveNotesState =
  { status: 'loaded'; notes: ObjectiveNote[] } | { status: 'failed' };
