/** What happened to a note while a call waited. */
export type NoteVerdict =
  | { status: 'saved' }
  | { status: 'refused'; reason: string; issues: string[] }
  | { status: 'queued' };
