/** The note that took the place of another, in the words the older note shows beneath it. */
export interface ObjectiveNoteReplacementRow {
  /** What the newer note chose, broke on, noticed or handed off. */
  headline: string;
  author: string;
  /** “In Dash” or “In the terminal” for a person's answer, otherwise `null`. */
  place: string | null;
  writtenAt: string;
}
