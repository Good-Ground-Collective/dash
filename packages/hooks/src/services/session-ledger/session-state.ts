import { agentHeartbeatStatuses } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

/** The key the session's own agent is stored under in `agents`; subagents use their agent ID. */
export const mainAgentKey = '';

/** What one session's hooks remember between processes, kept in `sessions/<sessionId>.json`. */
export const sessionStateSchema = z.object({
  nextSeq: z
    .int()
    .nonnegative()
    .default(0)
    .describe('The `seq` the next heartbeat in this session gets.'),
  lastWrittenAt: z
    .number()
    .nonnegative()
    .default(0)
    .describe('When the last heartbeat was written, in epoch milliseconds.'),
  agents: z
    .record(z.string(), z.enum(agentHeartbeatStatuses))
    .default({})
    .describe(
      'The last status sent for the main agent and each running subagent.',
    ),
  children: z
    .record(z.string(), z.array(z.string()))
    .default({})
    .describe(
      'The subagents each agent launched in the background that have not been seen finishing, keyed by the launching agent. A child counts as running until its own status is `complete`, `failed` or `error`, including before its start is seen.',
    ),
  awaitingAnswer: z
    .record(z.string(), z.string())
    .default({})
    .describe(
      "Agents whose blocking harness question is still open, each with that tool call's ID, or an empty string when the harness sent none. Its tool result, or the end of the turn, moves them back to `working`.",
    ),
  awaitingPrompt: z
    .array(z.string())
    .default([])
    .describe(
      "Agents whose async harness question is still open. Unrelated tool results do not answer it or send liveness heartbeats; the person's next prompt answers it, and session end clears it.",
    ),
  model: z
    .string()
    .optional()
    .describe('The model SessionStart reported, sent on later heartbeats.'),
  ended: z
    .boolean()
    .default(false)
    .describe(
      'The last heartbeat was SessionEnd. A resumed session writes again and clears it.',
    ),
});

export type SessionState = z.output<typeof sessionStateSchema>;
