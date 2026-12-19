/**
 * What the Objective page shows after a note was edited or deleted: the note it was about, and a
 * `message` when Mission Control didn't take it.
 */
export interface ObjectiveNoteResult {
  note: { id: string | null; message: string | null };
}
