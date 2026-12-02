import { z } from 'zod';

import { agentHeartbeatQuestionSchema } from '#src/agents/contracts/agent-heartbeat.ts';
import { characterHueSchema } from '#src/auth/definitions/character-hues/character-hues.ts';
import { agentNeedsYouKindSchema } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';

const timestampSchema = z.iso.datetime({ offset: true });

/** Where the item's agent is running, read from its session when the item is opened, listed or resolved, so open, listed and resolved items all carry it. The session's own row supplies it, else a subagent's row, which never supplies `machine`. */
export const needsYouWhereSchema = z.object({
  harness: z.string(),
  machine: z
    .string()
    .nullable()
    .describe('The latest machine the session reported.'),
  benchId: z.string().nullable(),
  reporterName: z.string().describe('The name the hooks report as.'),
  hue: characterHueSchema.describe(
    'The colour Dash draws the reporting account in.',
  ),
});

export type NeedsYouWhere = z.infer<typeof needsYouWhereSchema>;

/** What the session's own row last said, read from the session with `where`. */
export const needsYouSessionSummarySchema = z.object({
  text: z.string().describe('The summary exactly as the agent sent it.'),
  shortText: z
    .string()
    .nullable()
    .describe(
      'The one-line summary Mission Control wrote of `text`. `null` when none was written, or `text` has changed since.',
    ),
});

export type NeedsYouSessionSummary = z.infer<
  typeof needsYouSessionSummarySchema
>;

/** An agent waiting on a person. */
export const agentNeedsYouItemSchema = z.object({
  id: z.uuid(),
  reportedBy: z
    .uuid()
    .describe('The service account principal whose key reported the session.'),
  sessionId: z.string(),
  agentId: z
    .string()
    .nullable()
    .describe('The subagent that asked. `null` for the session itself.'),
  kind: agentNeedsYouKindSchema,
  question: agentHeartbeatQuestionSchema
    .nullable()
    .describe(
      'The question exactly as the agent sent it. `null` when it reported needing input without one.',
    ),
  where: needsYouWhereSchema
    .nullable()
    .describe(
      'Where the agent is running. `null` only when the session has no state at all.',
    ),
  sessionSummary: needsYouSessionSummarySchema
    .nullable()
    .describe(
      'What the session last said. `null` when its own row has no summary.',
    ),
  openedAt: timestampSchema.describe('When Mission Control raised the item.'),
  resolvedAt: timestampSchema
    .nullable()
    .describe(
      'When a later heartbeat left needs input or the session ended, or a heartbeat showed a lost session responding again. `null` while it is open.',
    ),
});

/** An objective setting whose initiative or epic is gone from the trackers, waiting on its owner. Only the owner is ever sent it. */
export const objectiveNeedsYouItemSchema = z.object({
  id: z.uuid(),
  kind: z.literal('orphaned_objective'),
  objective: z.object({
    nodeId: z.string(),
    title: z
      .string()
      .nullable()
      .describe('The last title the trackers reported. `null` when unknown.'),
  }),
  openedAt: timestampSchema.describe('When Mission Control raised the item.'),
  resolvedAt: timestampSchema
    .nullable()
    .describe(
      'When the owner decided, the orphan expired or the node came back. `null` while it is open.',
    ),
});

/** An open Jira issue assigned to the person that is due by the end of this week, or overdue. Only that person is ever sent it. */
export const jiraDueNeedsYouItemSchema = z.object({
  id: z.uuid(),
  kind: z.literal('jira_due_issue'),
  issue: z.object({
    key: z.string().min(1).describe('The issue key, such as `DL-10`.'),
    summary: z.string().min(1),
    url: z.url().describe('The issue’s page on its Jira site.'),
    dueDate: z.iso
      .date()
      .describe(
        'The day the issue is due, as Jira has it. Whether that is today or past is for the viewer’s calendar to say.',
      ),
  }),
  openedAt: timestampSchema.describe('When Mission Control raised the item.'),
  resolvedAt: timestampSchema
    .nullable()
    .describe(
      'When a read found the issue done, reassigned, or no longer due this week. `null` while it is open.',
    ),
});

/** A workflow matched by one of the person's watched-check rules whose latest run on its repository's default branch failed. Only that person is ever sent it. */
export const majorBreakNeedsYouItemSchema = z.object({
  id: z.uuid(),
  kind: z.literal('major_break'),
  workflow: z.object({
    repository: z.string().min(1).describe('The repository as `owner/name`.'),
    name: z.string().min(1),
    branch: z.string().min(1).describe('The repository’s default branch.'),
    runNumber: z.int().positive(),
    runUrl: z.url().describe('The failing run’s page on GitHub.'),
  }),
  openedAt: timestampSchema.describe('When Mission Control raised the item.'),
  resolvedAt: timestampSchema
    .nullable()
    .describe(
      'When a later run of the workflow passed on that branch, or the person stopped watching the workflow. `null` while it is open.',
    ),
});

/** Something waiting on a person, told apart by `kind`. Published as `needs-you.opened` and, once resolved, `needs-you.resolved`. */
export const needsYouItemSchema = z.discriminatedUnion('kind', [
  agentNeedsYouItemSchema,
  objectiveNeedsYouItemSchema,
  jiraDueNeedsYouItemSchema,
  majorBreakNeedsYouItemSchema,
]);

export type AgentNeedsYouItem = z.infer<typeof agentNeedsYouItemSchema>;
export type ObjectiveNeedsYouItem = z.infer<typeof objectiveNeedsYouItemSchema>;
export type JiraDueNeedsYouItem = z.infer<typeof jiraDueNeedsYouItemSchema>;
export type MajorBreakNeedsYouItem = z.infer<
  typeof majorBreakNeedsYouItemSchema
>;
export type NeedsYouItem = z.infer<typeof needsYouItemSchema>;

export const needsYouItemsSchema = z.object({
  items: z
    .array(needsYouItemSchema)
    .describe('Open items, newest first, at most the 100 newest.'),
});
