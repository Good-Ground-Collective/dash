import { z } from 'zod';
import { reportedCharacterHueSchema } from '#lib/theme/character-hue.ts';

const timestampSchema = z.iso.datetime({ offset: true }).pipe(z.coerce.date());

export const agentStatuses = [
  'working',
  'waiting',
  'question',
  'blocked',
  'complete',
  'failed',
  'error',
] as const;

export const agentStatusSchema = z.enum(agentStatuses);

export const agentLivenessSchema = z
  .enum(['live', 'stale', 'lost'])
  .describe(
    'Whether a working or waiting agent is still reporting. `stale` and `lost` mean it went silent while working or waiting; its next heartbeat makes it `live` again.',
  );

const agentQuestionSchema = z
  .object({
    text: z.string(),
    options: z
      .array(
        z.object({ label: z.string(), description: z.string().optional() }),
      )
      .optional(),
  })
  .describe(
    'The question exactly as the agent sent it, so it is untrusted text to show as plain text.',
  );

export const agentActivitySchema = z.object({
  status: agentStatusSchema,
  liveness: agentLivenessSchema,
  summary: z
    .string()
    .nullable()
    .describe('The latest summary reported, as plain text.'),
  shortSummary: z
    .string()
    .nullable()
    .default(null)
    .describe(
      'A one-line summary Mission Control wrote of `summary`, for a person who turned summaries on. `null` when none was written for the current `summary`.',
    ),
  question: agentQuestionSchema
    .nullable()
    .describe('The open question, from the latest heartbeat only.'),
  error: z
    .object({ kind: z.string(), message: z.string() })
    .nullable()
    .describe('What failed, from the latest heartbeat only.'),
  taskId: z.string().nullable(),
  workspace: z
    .object({
      directory: z.string().optional(),
      repository: z.string().optional(),
      branch: z.string().optional(),
    })
    .nullable()
    .describe('Where the agent is working, as it sent it.'),
  machine: z.string().nullable(),
  agent: z
    .object({ type: z.string().optional(), model: z.string().optional() })
    .nullable(),
  livenessChangedAt: timestampSchema.describe(
    'When `liveness` last changed. Of two rows with the same `highestSeq`, the later one is newer.',
  ),
  highestSeq: z.int().nonnegative(),
  startedAt: timestampSchema.describe('When its first heartbeat arrived.'),
  reportedAt: timestampSchema.describe(
    'When the agent emitted its latest heartbeat, by its own clock.',
  ),
  updatedAt: timestampSchema.describe(
    'When Mission Control received its latest heartbeat.',
  ),
});

const hueSchema = reportedCharacterHueSchema.describe(
  'The colour Dash draws the reporting account in. Reads as neutral when Mission Control sends none or one this build does not know.',
);

const reportedBySchema = z
  .uuid()
  .describe(
    'The service account principal whose key reported it. Two keys sending the same `sessionId` are two sessions.',
  );

/** One row of session state: a session's own, or one subagent's under it. Published as `agent.session.updated`. */
export const agentSessionStateSchema = agentActivitySchema.extend({
  reportedBy: reportedBySchema,
  sessionId: z.string(),
  agentId: z
    .string()
    .nullable()
    .describe('The subagent. `null` for the session itself.'),
  reporterName: z.string(),
  benchId: z.string().nullable(),
  harness: z.string(),
  hue: hueSchema,
});

export const subagentSchema = agentActivitySchema.extend({
  agentId: z.string(),
});

/** A session's usage as Mission Control totals it across the session and its subagents. */
export const agentSessionUsageSchema = z.object({
  inputTokens: z.number().nonnegative(),
  outputTokens: z.number().nonnegative(),
  cacheReadTokens: z.number().nonnegative(),
  cacheCreationTokens: z.number().nonnegative(),
  costUsd: z.number().nonnegative(),
  models: z.array(z.string()),
});

/** A session's usage totals, published as `agent.session.usage.updated`. */
export const agentSessionUsageTotalsSchema = z.object({
  reportedBy: reportedBySchema,
  sessionId: z.string(),
  usage: agentSessionUsageSchema,
});

export const agentSessionSchema = z.object({
  reportedBy: reportedBySchema,
  sessionId: z.string(),
  reporterName: z.string().describe('The name the hooks report as.'),
  benchId: z.string().nullable(),
  harness: z.string(),
  hue: hueSchema,
  parent: agentActivitySchema
    .nullable()
    .describe(
      'The session’s own state. `null` while only its subagents have reported.',
    ),
  subagents: z.array(subagentSchema).describe('Oldest first.'),
  usage: agentSessionUsageSchema
    .nullable()
    .default(null)
    .describe(
      'Totalled across the whole session and its subagents. `null` until any usage arrives.',
    ),
});

/** `GET /api/agents/sessions` on Mission Control. */
export const agentSessionsSchema = z.object({
  sessions: z
    .array(agentSessionSchema)
    .describe(
      'Sessions where anything reported in the last 24 hours, most recently updated first.',
    ),
});

export type AgentStatus = z.infer<typeof agentStatusSchema>;
export type AgentLiveness = z.infer<typeof agentLivenessSchema>;
export type AgentActivity = z.infer<typeof agentActivitySchema>;
export type AgentSessionState = z.infer<typeof agentSessionStateSchema>;
export type AgentSessionUsage = z.infer<typeof agentSessionUsageSchema>;
export type AgentSessionUsageTotals = z.infer<
  typeof agentSessionUsageTotalsSchema
>;
export type Subagent = z.infer<typeof subagentSchema>;
export type AgentSession = z.infer<typeof agentSessionSchema>;
