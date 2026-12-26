import type { ObjectiveNote } from '#lib/api/objective-notes/objective-notes-contracts.ts';
import type { ObjectiveNoteFieldRow } from '#lib/objectives/notes/objective-note-field-row.ts';
import type { ObjectiveNoteReplacementRow } from '#lib/objectives/notes/objective-note-replacement-row.ts';

/** One note in an objective's Notes section. */
export interface ObjectiveNoteRow {
  id: string;
  kind: ObjectiveNote['kind'];
  fields: ObjectiveNoteFieldRow[];
  /** “You” or the person’s name for an answer someone gave, else “agent on juniper”. */
  author: string;
  place: string | null;
  ticket: string | null;
  /** “5 minutes ago”. */
  writtenAt: string;
  writtenAtIso: string;
  /** The area of a problem; `null` for every other kind. */
  area: string | null;
  /** Whether a problem is fixed; `null` for every other kind. */
  fixed: boolean | null;
  isNew: boolean;
  replacement: ObjectiveNoteReplacementRow | null;
}
