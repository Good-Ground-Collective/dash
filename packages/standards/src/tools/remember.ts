import { z } from 'zod';

import {
  refusalIssues,
  refusalReason,
} from '#src/contracts/mission-memory/refused-note.js';
import { missionNoteFields as fields } from '#src/messages/mission/mission-note-fields.js';
import { missionNoteKinds } from '#src/messages/mission/mission-vocabulary.js';
import { ToolDefinition } from '#src/tools/tool-definition.js';

/** The states of a `remember` call: the note is filed, Mission Control refused it, or it waits for a connection. */
export const rememberStatuses = ['saved', 'refused', 'queued'] as const;

/** Keeps a note for the mission, for the agents that work on it later. The hook adds the session, the agent and the working folder. */
export const remember = new ToolDefinition({
  name: 'remember',
  version: '1.0',
  input: z.object({
    kind: z
      .enum(missionNoteKinds)
      .describe(
        'What the note is. The tool checks that the fields of this kind are present.',
      ),
    question: fields.question.optional(),
    choice: fields.choice.optional(),
    reason: fields.reason,
    whatBroke: fields.whatBroke.optional(),
    tried: fields.tried.optional(),
    fixed: fields.fixed.optional(),
    area: fields.area.optional(),
    note: fields.note.optional(),
    usefulWhen: fields.usefulWhen.optional(),
    whereThingsStand: fields.whereThingsStand.optional(),
    next: fields.next.optional(),
    ticket: fields.ticket,
    replaces: fields.replaces,
    scope: fields.scope
      .optional()
      .describe('Where to file the note when the session runs no mission.'),
  }),
  output: z.object({
    status: z
      .enum(rememberStatuses)
      .describe(
        '`saved` when the note is filed. `refused` when Mission Control would not take it, with the `reason`. `queued` when it waits to be sent.',
      ),
    noteId: z.uuid().describe('The id the note has, or would have had.'),
    reason: refusalReason
      .optional()
      .describe('Set when `status` is `refused`; why.'),
    issues: refusalIssues
      .optional()
      .describe('Set when `status` is `refused`; every problem found.'),
  }),
});

export type RememberInput = z.input<typeof remember.input>;

export type RememberOutput = z.infer<typeof remember.output>;
