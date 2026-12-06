import { z } from 'zod';

import { MessageDefinition } from '#src/envelope/message-definition.js';
import { identifier } from '#src/messages/agent/agent-identifiers.js';

/** A person asked an agent session to stop after its current step and leave its work as it is. Dash writes it into the session's inbox. */
export const agentStop = new MessageDefinition({
  kind: 'agent.stop',
  version: '1.0',
  payload: z.object({
    sessionId: identifier.describe('The harness session asked to stop.'),
    agentId: identifier
      .optional()
      .describe(
        'The agent inside the session, when the request is for one agent rather than the whole session.',
      ),
    reason: z
      .string()
      .min(1)
      .max(500)
      .optional()
      .describe('Why the person asked, as they wrote it.'),
    requestedBy: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe('Display name of the person who asked.'),
  }),
});

export type AgentStop = z.infer<typeof agentStop.schema>;
