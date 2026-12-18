import {
  type FieldProblem,
  MissionNoteText,
  missionNoteTextLimit,
} from '@good-ground-collective/agentic-communication-standards';

import type { RememberCall } from '#src/services/tool-server/remember/remember-call.js';

type NoteKind = RememberCall['kind'];

const requiredFields = {
  decision: ['question', 'choice'],
  problem: ['whatBroke', 'tried', 'fixed', 'area'],
  observation: ['note', 'usefulWhen'],
  handoff: ['whereThingsStand', 'next'],
} as const satisfies Record<NoteKind, readonly (keyof RememberCall)[]>;

/** What is wrong with a `remember` call before anything is written. */
export class RememberProblems {
  /** One problem for each field the call's kind needs and the call leaves out. */
  static missing(call: RememberCall): FieldProblem[] {
    return requiredFields[call.kind]
      .filter((field) => call[field] === undefined)
      .map((field) => ({
        path: field,
        message: `A ${call.kind} note needs ${field}.`,
      }));
  }

  /** The problem with a note whose text fields add up to more than the limit, if it is that long. */
  static tooLong(call: RememberCall): FieldProblem | undefined {
    return MissionNoteText.tooLong(call)
      ? {
          path: '',
          message: `The text fields add up to ${MissionNoteText.length(call)} characters; a note holds at most ${missionNoteTextLimit} together. Shorten it or split it into two notes.`,
        }
      : undefined;
  }
}
