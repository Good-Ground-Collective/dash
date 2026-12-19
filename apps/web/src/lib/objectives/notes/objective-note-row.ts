import type { ObjectiveNote } from '#lib/api/objective-notes/objective-notes-contracts.ts';

/** One field of a note: what the owner reads and edits, by its name on the note. */
export interface ObjectiveNoteFieldRow {
  name: string;
  label: string;
  /** Empty for an optional field the note left out. */
  value: string;
  /** The most characters Mission Control keeps for the field. */
  limit: number;
}

/** The note that took the place of another, in the words the older note shows beneath it. */
export interface ObjectiveNoteReplacementRow {
  /** What the newer note chose, broke on, noticed or handed off. */
  headline: string;
  author: string;
  /** “In Dash” or “In the terminal” for an owner's answer, otherwise `null`. */
  place: string | null;
  writtenAt: string;
}

/** One note in an objective's Notes section. */
export interface ObjectiveNoteRow {
  id: string;
  kind: ObjectiveNote['kind'];
  fields: ObjectiveNoteFieldRow[];
  /** “You” for an answer the owner gave, else “agent on juniper”. */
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

/** The notes of one kind, as the section lists them. */
export interface ObjectiveNoteGroup {
  key: ObjectiveNote['kind'];
  title: string;
  rows: ObjectiveNoteRow[];
}
