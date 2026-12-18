import { z } from 'zod';

import {
  harnessName,
  identifier,
} from '#src/messages/agent/agent-identifiers.js';
import {
  missionIdSchema,
  missionScopeKindSchema,
} from '#src/messages/mission/mission-status-writer.js';
import {
  missionNoteTextLimit,
  missionNoteTicketLength,
  missionProblemAreaLength,
} from '#src/messages/mission/mission-vocabulary.js';

const noteText = z.string().min(1).max(missionNoteTextLimit);

/** The fields mission notes are built from, each described once for every message, tool and contract that carries it. */
export const missionNoteFields = {
  sessionId: identifier.describe('The harness session that wrote the note.'),
  harness: harnessName.describe('The harness the session runs in.'),
  agentId: identifier
    .optional()
    .describe('The sub-agent that wrote the note; absent for the main agent.'),
  agentType: identifier
    .optional()
    .describe('The sub-agent type, when a sub-agent wrote the note.'),
  scope: z
    .object({ kind: missionScopeKindSchema, id: missionIdSchema })
    .describe('The epic or initiative the note is filed under.'),
  repository: z
    .string()
    .min(1)
    .max(256)
    .regex(/^[^/\s]+\/[^/\s]+$/)
    .optional()
    .describe(
      "The repository of the session's checkout, as `owner/name`. The scope key needs it to place a bare number.",
    ),
  ticket: z
    .string()
    .min(1)
    .max(missionNoteTicketLength)
    .optional()
    .describe(
      'The ticket the note is about, such as `acme/tracker#981` or a Jira key.',
    ),
  replaces: z
    .uuid()
    .optional()
    .describe(
      'The envelope `id` of an earlier note of the same kind and scope that this one replaces.',
    ),
  question: noteText.describe('A decision: what had to be decided.'),
  choice: noteText.describe('A decision: what was chosen.'),
  reason: noteText.optional().describe('A decision: why it was chosen.'),
  whatBroke: noteText.describe('A problem: what went wrong.'),
  tried: noteText.describe('A problem: what was tried.'),
  fixed: z.boolean().describe('A problem: whether it is solved.'),
  area: z
    .string()
    .min(1)
    .max(missionProblemAreaLength)
    .describe(
      'A problem: where it was. Open on the wire: a value outside `missionProblemAreas` shows as itself.',
    ),
  note: noteText.describe('An observation: what was noticed.'),
  usefulWhen: noteText.describe('An observation: when knowing it helps.'),
  whereThingsStand: noteText.describe('A handoff: the state of the work.'),
  next: noteText.describe('A handoff: what to do next.'),
};
