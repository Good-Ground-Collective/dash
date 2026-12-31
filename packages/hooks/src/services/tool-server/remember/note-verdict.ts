/** What happened to a note or a report while a call waited. */
export type NoteVerdict =
  | { status: 'saved' }
  | { status: 'refused'; reason: string; issues: string[] }
  | { status: 'queued' };
