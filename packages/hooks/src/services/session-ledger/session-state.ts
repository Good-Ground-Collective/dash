import {
  agentHeartbeat,
  agentHeartbeatStatuses,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

/** The key the session's own agent is stored under in `agents`; subagents use their agent ID. */
export const mainAgentKey = '';

/** The heartbeat standard's own question schema, so a stored question keeps every field the standard defines. */
const heartbeatQuestionSchema =
  // eslint-disable-next-line preflight/no-shape-in-symbol-names -- `shape` is Zod's accessor for an object schema's fields, not a name chosen here
  agentHeartbeat.schema.shape.payload.shape.question.unwrap();

const deferredQuestionSchema = z.object({
  question: heartbeatQuestionSchema,
  toolUseId: z
    .string()
    .default('')
    .describe(
      "The ID of the tool call that asked the question, or an empty string when the harness sent none. The turn's end raises the question again unless the agent's open question is this call's.",
    ),
});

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
      "Agents whose current status is an open harness question, blocking or deferred, each with that tool call's ID, or an empty string when the harness sent none. Liveness heartbeats are held back while the entry is present. Any heartbeat the agent writes without a question tool awaiting an answer drops its entry. A deferred question's open state lives in `awaitingPrompt` and `deferredQuestions`, and the re-raise at the turn end records this entry again.",
    ),
  awaitingPrompt: z
    .array(z.string())
    .default([])
    .describe(
      "Agents whose deferred harness question is still open. Later heartbeats, such as permission requests and tool results, show while the turn runs; the turn's end, and a resume session start, re-raise the question from `deferredQuestions` instead of reporting `complete`. Only the person's next prompt, a new session's start (not a resume or compaction), a session end, a failed turn, or the end of the subagent that asked clears the entry.",
    ),
  deferredQuestions: z
    .record(z.string(), deferredQuestionSchema)
    .default({})
    .describe(
      "The question each agent in `awaitingPrompt` asked, with the call that asked it, kept so the turn's end can raise it again after later heartbeats replaced it. Dropped with the agent's `awaitingPrompt` entry.",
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
