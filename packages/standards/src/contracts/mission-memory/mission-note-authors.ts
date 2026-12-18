import { z } from 'zod';

import {
  identifier,
  harnessName,
} from '#src/messages/agent/agent-identifiers.js';

/** The ways the owner answers a question. */
export const missionOwnerChannels = ['dash', 'terminal'] as const;

/** Who wrote a note: an agent, or the owner through an answered question. */
export const missionNoteAuthorSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('agent'),
    reporterName: identifier.describe('The reporter the agent ran under.'),
    harness: harnessName,
    sessionId: identifier,
    agentId: identifier.nullable().describe('Null for the main agent.'),
    agentType: identifier
      .nullable()
      .describe('The sub-agent type; null when the main agent wrote the note.'),
  }),
  z.object({
    kind: z.literal('owner'),
    answeredIn: z
      .enum(missionOwnerChannels)
      .describe('Where the owner answered the question.'),
    questionId: z.uuid().describe('The question the owner answered.'),
  }),
]);

export type MissionNoteAuthor = z.infer<typeof missionNoteAuthorSchema>;

/** How a note's author is named wherever notes are shown. */
export class MissionNoteAuthors {
  /** `<agentType or "agent"> on <reporterName>` for an agent, `the owner, in Dash` or `the owner, in the terminal` for the owner. */
  static label(author: MissionNoteAuthor): string {
    if (author.kind === 'agent') {
      return `${author.agentType ?? 'agent'} on ${author.reporterName}`;
    }
    if (author.answeredIn === 'dash') {
      return 'the owner, in Dash';
    }

    return 'the owner, in the terminal';
  }
}
