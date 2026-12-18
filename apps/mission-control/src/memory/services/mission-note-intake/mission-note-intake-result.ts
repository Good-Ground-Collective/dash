/** What taking in a note answers: `created`, or `duplicate` for one already stored, each with the note's id; or `invalid` with the reason and what to change, when nothing was stored. */
export type MissionNoteIntakeResult =
  | { outcome: 'created' | 'duplicate'; noteId: string }
  | {
      outcome: 'invalid';
      reason:
        | 'malformed'
        | 'id-in-use'
        | 'note-too-long'
        | 'observation-limit'
        | 'unknown-replaces';
      issues: { path: string; message: string }[];
    };
