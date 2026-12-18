import {
  missionNoteAuthorSchema,
  missionNoteFields,
  missionNoteKinds,
  missionScopeKeySchema,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

/** The objective's tracker node id, as `GET /objectives/:id/mission` takes it. */
export const objectiveNotesParamsSchema = z.object({
  id: z.string().min(1).max(200),
});

export const objectiveNoteParamsSchema = objectiveNotesParamsSchema.extend({
  noteId: z.uuid(),
});

const noteFieldsSchema = z
  .record(z.string(), z.union([z.string(), z.boolean()]))
  .describe(
    'The text, flags and area the kind keeps; a field the note left out is absent.',
  );

const replacingNoteSchema = z.object({
  noteId: z.uuid(),
  kind: z.enum(missionNoteKinds),
  writtenAt: z.iso.datetime({ offset: true }),
  author: missionNoteAuthorSchema,
  fields: noteFieldsSchema,
});

export const objectiveNoteSchema = replacingNoteSchema.extend({
  ticket: z
    .string()
    .nullable()
    .describe('The ticket the note is about, or null when it names none.'),
  editedAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('When the owner last edited the note; null when never.'),
  replacedBy: replacingNoteSchema
    .nullable()
    .describe('The note that took the place of this one; null when current.'),
  isNew: z
    .boolean()
    .describe(
      'Whether the note was written since the mission last resumed and after the owner last saw the notes.',
    ),
});

/** `GET /objectives/:id/notes`. */
export const objectiveNotesResponseSchema = z.object({
  scope: missionScopeKeySchema.describe('The key the notes are filed under.'),
  notes: z
    .array(objectiveNoteSchema)
    .describe('Every note filed under the scope, newest first.'),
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

/** What each kind of note lets the owner change, built from the fields agents write it with. */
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
