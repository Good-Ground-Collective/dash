import {
  MissionNoteText,
  missionNoteTextFields,
  missionNoteTextLimit,
} from '@good-ground-collective/agentic-communication-standards';

import { z } from 'zod';

import type {
  MissionNoteFields,
  MissionNoteRecord,
} from '#src/memory/contracts/mission-note.ts';
import { objectiveNoteEditableFields } from '#src/memory/contracts/objective-note.ts';
import { MissionNoteEditInvalidError } from '#src/memory/errors.ts';

const textSourceSchema = z.object(
  Object.fromEntries(
    missionNoteTextFields.map((field) => [field, z.string().optional()]),
  ),
);

/** Checks the changes the owner makes to a note against what its kind keeps. */
export class ObjectiveNoteEdits {
  /** The changes as the note's kind takes them. Throws `MissionNoteEditInvalidError` when none is named, one names a field the kind does not keep or a value its field refuses, or the text of the changed note adds up to more than the limit. */
  static checked(props: {
    note: MissionNoteRecord;
    changes: MissionNoteFields;
  }): MissionNoteFields {
    const { note, changes } = props;
    if (Object.keys(changes).length === 0) {
      throw new MissionNoteEditInvalidError({
        reason: 'Name at least one field to change.',
      });
    }

    const parsed = objectiveNoteEditableFields[note.kind].safeParse(changes);
    if (!parsed.success) {
      throw new MissionNoteEditInvalidError({
        reason: parsed.error.issues
          .map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`)
          .join('; '),
      });
    }

    const accepted: MissionNoteFields = {};
    for (const [field, value] of Object.entries(parsed.data)) {
      if (value !== undefined) {
        accepted[field] = value;
      }
    }

    const text = textSourceSchema.parse({ ...note.fields, ...accepted });
    if (MissionNoteText.tooLong(text)) {
      throw new MissionNoteEditInvalidError({
        reason: `A note's text fields may add up to ${String(missionNoteTextLimit)} characters; this one would add up to ${String(MissionNoteText.length(text))}. Shorten it.`,
      });
    }
    return accepted;
  }
}
