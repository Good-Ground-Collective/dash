import {
  missionMemory,
  missionScopeKeySchema,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';
import { answererSchema } from '#lib/api/people/person-name-contracts.ts';

const [decisionNote, problemNote, observationNote, handoffNote] =
  missionMemory.schema['shape'].notes.element.options;

const replacingFields = {
  scope: true,
  ticket: true,
  editedAt: true,
} as const;

const authoredFields = {
  answeredBy: answererSchema.describe(
    'Whose answer an owner’s note keeps. `null` for an agent’s note, or when their account is gone.',
  ),
};

const replacingNoteSchema = z.discriminatedUnion('kind', [
  decisionNote.omit(replacingFields).extend(authoredFields),
  problemNote.omit(replacingFields).extend(authoredFields),
  observationNote.omit(replacingFields).extend(authoredFields),
  handoffNote.omit(replacingFields).extend(authoredFields),
]);

const listedFields = {
  ...authoredFields,
  replacedBy: replacingNoteSchema
    .nullable()
    .describe('The note that took the place of this one; null when current.'),
  isNew: z
    .boolean()
    .describe(
      'Whether Mission Control received the note since the mission last resumed and after the owner last saw the notes.',
    ),
};

/** A `mission-memory` note with the note that replaced it and whether it is new to the owner. */
export const objectiveNoteSchema = z.discriminatedUnion('kind', [
  decisionNote.extend(listedFields),
  problemNote.extend(listedFields),
  observationNote.extend(listedFields),
  handoffNote.extend(listedFields),
]);

/** `GET /objectives/:id/notes`. */
export const objectiveNotesSchema = z.object({
  scope: missionScopeKeySchema.describe('The key the notes are filed under.'),
  notes: z
    .array(objectiveNoteSchema)
    .describe('Every note filed under the scope, newest first.'),
  readAt: z.iso
    .datetime({ offset: true })
    .describe('When Mission Control read the notes.'),
});

/**
 * The text fields and the fixed flag of a note that the owner changes, each by its name on the
 * note.
 */
export const objectiveNoteChangesSchema = z.record(
  z.string(),
  z.union([z.string(), z.boolean()]),
);

export type ObjectiveNote = z.infer<typeof objectiveNoteSchema>;
export type ObjectiveNotes = z.infer<typeof objectiveNotesSchema>;
export type ObjectiveNoteChanges = z.infer<typeof objectiveNoteChangesSchema>;
