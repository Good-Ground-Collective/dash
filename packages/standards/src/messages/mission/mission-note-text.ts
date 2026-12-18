import { missionNoteTextLimit } from '#src/messages/mission/mission-vocabulary.js';

/** The fields of a note that hold free text, across every kind. */
export const missionNoteTextFields = [
  'question',
  'choice',
  'reason',
  'whatBroke',
  'tried',
  'note',
  'usefulWhen',
  'whereThingsStand',
  'next',
] as const;

export type MissionNoteTextSource = {
  [Field in (typeof missionNoteTextFields)[number]]?: string | undefined;
};

/**
 * Measures the free text of one note. The limit covers the text fields together, not each
 * alone, and lives here rather than in the schema because a refinement does not reach the
 * JSON Schemas. Mission Control enforces it.
 */
export class MissionNoteText {
  /** The text fields of the note added up, in code units, the way JavaScript counts a string's length. */
  static length(payload: MissionNoteTextSource): number {
    let total = 0;

    for (const field of missionNoteTextFields) {
      total += payload[field]?.length ?? 0;
    }

    return total;
  }

  /** Whether the note's text fields add up to more than `missionNoteTextLimit`. */
  static tooLong(payload: MissionNoteTextSource): boolean {
    return MissionNoteText.length(payload) > missionNoteTextLimit;
  }
}
