import { z } from 'zod';

import { ContractDefinition } from '#src/contracts/contract-definition.js';
import { missionNoteAuthorSchema } from '#src/contracts/mission-memory/mission-note-authors.js';
import { missionNoteFields as fields } from '#src/messages/mission/mission-note-fields.js';
import { missionScopeKeySchema } from '#src/messages/mission/mission-scope-key.js';
import { missionNoteTicketLength } from '#src/messages/mission/mission-vocabulary.js';

const storedNote = {
  noteId: z.uuid().describe('The envelope `id` of the note.'),
  scope: missionScopeKeySchema.describe(
    'The key the note is filed under, which can be an initiative or another epic than the mission.',
  ),
  ticket: z.string().min(1).max(missionNoteTicketLength).nullable(),
  writtenAt: z.iso.datetime(),
  editedAt: z.iso
    .datetime()
    .nullable()
    .describe('When the note was last edited; null when it never was.'),
  author: missionNoteAuthorSchema,
};

/** The notes Mission Control keeps for one mission, which the bench copies and `recall` returns. */
export const missionMemory = new ContractDefinition({
  name: 'mission-memory',
  version: '1.0',
  schema: z.object({
    scope: missionScopeKeySchema.describe('The mission the notes are for.'),
    notes: z.array(
      z.discriminatedUnion('kind', [
        z.object({
          ...storedNote,
          kind: z.literal('decision'),
          question: fields.question,
          choice: fields.choice,
          reason: fields.reason.describe(
            `${fields.reason.description ?? ''} Omitted when the decision gave no reason.`.trim(),
          ),
          replaces: fields.replaces.describe(
            `${fields.replaces.description ?? ''} Omitted when the note replaces none.`.trim(),
          ),
        }),
        z.object({
          ...storedNote,
          kind: z.literal('problem'),
          whatBroke: fields.whatBroke,
          tried: fields.tried,
          fixed: fields.fixed,
          area: fields.area,
          replaces: fields.replaces.describe(
            `${fields.replaces.description ?? ''} Omitted when the note replaces none.`.trim(),
          ),
        }),
        z.object({
          ...storedNote,
          kind: z.literal('observation'),
          note: fields.note,
          usefulWhen: fields.usefulWhen,
        }),
        z.object({
          ...storedNote,
          kind: z.literal('handoff'),
          whereThingsStand: fields.whereThingsStand,
          next: fields.next,
        }),
      ]),
    ),
  }),
});

export type MissionMemory = z.infer<typeof missionMemory.schema>;
