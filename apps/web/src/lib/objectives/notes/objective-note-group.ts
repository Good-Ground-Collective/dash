import type { ObjectiveNote } from '#lib/api/objective-notes/objective-notes-contracts.ts';
import type { ObjectiveNoteRow } from '#lib/objectives/notes/objective-note-row.ts';

/** The notes of one kind, as the section lists them. */
export interface ObjectiveNoteGroup {
  key: ObjectiveNote['kind'];
  title: string;
  rows: ObjectiveNoteRow[];
}
