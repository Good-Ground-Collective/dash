/** One field of a note: what the owner reads and edits, by its name on the note. */
export interface ObjectiveNoteFieldRow {
  name: string;
  label: string;
  /** Empty for an optional field the note left out. */
  value: string;
  /**
   * The most characters Mission Control keeps for the field. The text fields of a note share
   * `missionNoteTextLimit` between them; the area of a problem has `missionProblemAreaLength`.
   */
  limit: number;
}
