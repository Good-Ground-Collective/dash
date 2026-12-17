import { z } from 'zod';

import { agentHeartbeatQuestionSchema } from '#src/agents/contracts/agent-heartbeat.ts';
import { needsYouAskSchema } from '#src/agents/contracts/needs-you-ask.ts';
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
  asks: z
    .array(needsYouAskSchema)
    .optional()
    .describe(
      'Every question the agent asked through its mailbox that is still open, newest first. Absent on items with none open.',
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

/** GitHub or Jira text that names the person and that the classifier judged to need them, or could not judge. Only that person is ever sent it. */
export const mentionNeedsYouItemSchema = z.object({
  id: z.uuid(),
  kind: z.literal('mention'),
  mention: z.object({
    provider: z.string().min(1).describe('`github` or `jira`.'),
    externalId: z
      .string()
      .min(1)
      .describe('The provider’s id for it, which names it to dismiss it.'),
    author: z.string().min(1).describe('How the provider shows who wrote it.'),
    excerpt: z
      .string()
      .min(1)
      .describe('The start of what was written, without quoted lines.'),
    url: z
      .url()
      .describe('The comment, review or description on its provider.'),
    subject: z
      .string()
      .min(1)
      .describe(
        'The issue, pull request or ticket it was written on, such as `acme-widgets/storefront#12 Fix the cart`.',
      ),
    urgency: z
      .int()
      .min(1)
      .max(5)
      .describe(
        'How soon it needs the person, 1 to 5, from the classifier. 3 when it could not judge.',
      ),
  }),
  openedAt: timestampSchema.describe('When Mission Control raised the item.'),
  resolvedAt: timestampSchema
    .nullable()
    .describe(
      'When a later version of the mention no longer names the person, the classifier hid it or the person did. `null` while it is open.',
    ),
});

/** An artifact an agent made for the person without asking anything about it. Only that person is ever sent it. It is listed quietly after everything else, is never pushed, and is not counted. */
export const artifactToLookAtNeedsYouItemSchema = z.object({
  id: z.uuid(),
  kind: z.literal('artifact_to_look_at'),
  artifactId: z
    .uuid()
    .describe('The artifact, whose page is `/artifacts/:artifactId`.'),
  title: z
    .string()
    .describe(
      'The artifact’s title, as the agent wrote it, so it is untrusted text to show as plain text.',
    ),
  thumbnailUrl: z
    .string()
    .nullable()
    .describe('The artifact’s thumbnail. `null` until one is rendered.'),
  agentName: z
    .string()
    .describe(
      'The agent that made the artifact, so it is untrusted text to show as plain text.',
    ),
  openedAt: timestampSchema.describe('When Mission Control raised the item.'),
  resolvedAt: timestampSchema
    .nullable()
    .describe(
      'When the person opened the artifact or dismissed the card, or a question took the artifact up. `null` while it is open.',
    ),
});

/** Something waiting on a person, or an artifact for them to look at, told apart by `kind`. Published as `needs-you.opened` and, once resolved, `needs-you.resolved`. `needs-you.resolved` also means the item is no longer in this person's Needs you: a request the person dismissed, which stays open for its agent, arrives under it with `resolvedAt` `null`. */
export const needsYouItemSchema = z.discriminatedUnion('kind', [
  agentNeedsYouItemSchema,
  objectiveNeedsYouItemSchema,
  jiraDueNeedsYouItemSchema,
  majorBreakNeedsYouItemSchema,
  mentionNeedsYouItemSchema,
  artifactToLookAtNeedsYouItemSchema,
]);

export type AgentNeedsYouItem = z.infer<typeof agentNeedsYouItemSchema>;
export type ObjectiveNeedsYouItem = z.infer<typeof objectiveNeedsYouItemSchema>;
export type JiraDueNeedsYouItem = z.infer<typeof jiraDueNeedsYouItemSchema>;
export type MajorBreakNeedsYouItem = z.infer<
  typeof majorBreakNeedsYouItemSchema
>;
export type MentionNeedsYouItem = z.infer<typeof mentionNeedsYouItemSchema>;
export type ArtifactToLookAtNeedsYouItem = z.infer<
  typeof artifactToLookAtNeedsYouItemSchema
>;
export type NeedsYouItem = z.infer<typeof needsYouItemSchema>;

export const needsYouItemsSchema = z.object({
  items: z
    .array(needsYouItemSchema)
    .describe(
      'Open items, newest first, at most the 100 newest of each group: agent items with major breaks and mentions, lost agents, and artifacts to look at.',
    ),
});
