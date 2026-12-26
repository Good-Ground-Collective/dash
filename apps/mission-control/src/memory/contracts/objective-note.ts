import {
  missionNoteFields,
  missionScopeKeySchema,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { personNameSchema } from '#src/auth/contracts/person-name.ts';

import { missionMemoryNoteSchema } from '#src/memory/contracts/mission-memory-note.ts';

export const objectiveNotesParamsSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(200)
    .describe(
      "The objective's tracker node id, as `GET /objectives/:id/mission` takes it.",
    ),
});

export const objectiveNoteParamsSchema = objectiveNotesParamsSchema.extend({
  noteId: z.uuid().describe('The note to change or delete.'),
});

const [decisionNote, problemNote, observationNote, handoffNote] =
  missionMemoryNoteSchema.options;

const replacingFields = {
  scope: true,
  ticket: true,
  editedAt: true,
} as const;

const authoredFields = {
  answeredBy: personNameSchema
    .nullable()
    .describe(
      "Who gave the answer a note with an `owner` author was kept from. `null` for an agent's note, or when their account is gone.",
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
      "Whether Mission Control received the note since the mission last resumed and after the reader last saw the notes, whatever the agent's clock said.",
    ),
};

/** A `mission-memory` note with the note that replaced it and whether it is new to the reader. */
export const objectiveNoteSchema = z.discriminatedUnion('kind', [
  decisionNote.extend(listedFields),
  problemNote.extend(listedFields),
  observationNote.extend(listedFields),
  handoffNote.extend(listedFields),
]);

/** `GET /objectives/:id/notes`. */
export const objectiveNotesResponseSchema = z.object({
  scope: missionScopeKeySchema.describe('The key the notes are filed under.'),
  notes: z
    .array(objectiveNoteSchema)
    .describe('Every note filed under the scope, newest first.'),
  readAt: z.iso
    .datetime({ offset: true })
    .describe(
      'When Mission Control read the notes. Sending it back to `POST /objectives/:id/notes/seen` marks only the notes received up to this time as seen.',
    ),
});

/** `POST /objectives/:id/notes/seen`. */
export const objectiveNotesSeenBodySchema = z.strictObject({
  readAt: z.iso
    .datetime({ offset: true })
    .describe('The `readAt` of the notes the reader was shown.'),
});

/** The fields a `PATCH` may change, each as the note kind keeps it. Which of them a note takes depends on its kind. */
export const objectiveNoteChangesSchema = z.record(
  z.string(),
  z.union([z.string(), z.boolean()]),
);

export type ObjectiveNote = z.infer<typeof objectiveNoteSchema>;
export type ObjectiveNotesResponse = z.infer<
  typeof objectiveNotesResponseSchema
>;

/** What each kind of note lets a member change, built from the fields agents write it with. */
export const objectiveNoteEditableFields = {
  decision: z
    .strictObject({
      question: missionNoteFields.question,
      choice: missionNoteFields.choice,
      reason: missionNoteFields.reason,
    })
    .partial(),
  problem: z
    .strictObject({
      whatBroke: missionNoteFields.whatBroke,
      tried: missionNoteFields.tried,
      fixed: missionNoteFields.fixed,
      area: missionNoteFields.area,
    })
    .partial(),
  observation: z
    .strictObject({
      note: missionNoteFields.note,
      usefulWhen: missionNoteFields.usefulWhen,
    })
    .partial(),
  handoff: z
    .strictObject({
      whereThingsStand: missionNoteFields.whereThingsStand,
      next: missionNoteFields.next,
    })
    .partial(),
} as const;
