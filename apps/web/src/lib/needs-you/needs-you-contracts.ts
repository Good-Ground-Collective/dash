import { z } from 'zod';
import { needsYouAskSchema } from '#lib/needs-you/needs-you-ask-contracts.ts';
import { reportedCharacterHueSchema } from '#lib/theme/character-hue.ts';

const timestampSchema = z.iso.datetime({ offset: true }).pipe(z.coerce.date());

export const agentNeedsYouKindSchema = z
  .enum(['needs_input', 'stopped_responding'])
  .describe(
    '`needs_input` is an agent waiting on an answer. `stopped_responding` is a session the watchdog marked lost.',
  );

export const needsYouQuestionSchema = z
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

/** Where an item's agent is running, read from its session. */
export const needsYouWhereSchema = z.object({
  harness: z.string(),
  machine: z
    .string()
    .nullable()
    .describe('The latest machine the session reported.'),
  benchId: z.string().nullable(),
  reporterName: z.string().describe('The name the hooks report as.'),
  hue: reportedCharacterHueSchema.describe(
    'The colour Dash draws the reporting account in. Reads as neutral when Mission Control sends none or one this build does not know.',
  ),
});

/** What the session's own row last said, read from the session. */
export const needsYouSessionSummarySchema = z.object({
  text: z.string().describe('The summary exactly as the agent sent it.'),
  shortText: z
    .string()
    .nullable()
    .describe(
      'The one-line summary Mission Control wrote of `text`. `null` when none was written for the current `text`.',
    ),
});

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
  question: needsYouQuestionSchema
    .nullable()
    .describe(
      '`null` when the agent reported needing input without asking anything.',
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
    .default(null)
    .describe(
      'What the session last said. `null` when its own row has no summary.',
    ),
  openedAt: timestampSchema.describe('When Mission Control raised the item.'),
  resolvedAt: timestampSchema
    .nullable()
    .describe(
      'When a later heartbeat left needs input or the session ended. `null` while it is open.',
    ),
});

/** An objective setting whose initiative or epic is gone from the trackers, waiting on its owner. */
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

/** An open Jira issue assigned to the person that is due by the end of this week, or overdue. */
export const jiraDueNeedsYouItemSchema = z.object({
  id: z.uuid(),
  kind: z.literal('jira_due_issue'),
  issue: z.object({
    key: z.string().min(1).describe('The issue key, such as `DL-10`.'),
    summary: z
      .string()
      .min(1)
      .describe(
        'The issue title as Jira has it, so it is untrusted text to show as plain text.',
      ),
    url: z
      .url({ protocol: /^https$/u })
      .describe('The issue’s page on its Jira site.'),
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
      'When a read found the issue done, reassigned or no longer due this week. `null` while it is open.',
    ),
});

/** A workflow one of the person's watched-check rules matches whose latest run on its repository's default branch failed. */
export const majorBreakNeedsYouItemSchema = z.object({
  id: z.uuid(),
  kind: z.literal('major_break'),
  workflow: z.object({
    repository: z.string().min(1).describe('The repository as `owner/name`.'),
    name: z
      .string()
      .min(1)
      .describe(
        'The workflow name as GitHub has it, so it is untrusted text to show as plain text.',
      ),
    branch: z.string().min(1).describe('The repository’s default branch.'),
    runNumber: z.int().positive(),
    runUrl: z
      .url({ protocol: /^https$/u })
      .describe('The failing run’s page on GitHub.'),
  }),
  openedAt: timestampSchema.describe('When Mission Control raised the item.'),
  resolvedAt: timestampSchema
    .nullable()
    .describe(
      'When a later run of the workflow passed on that branch, or the person stopped watching the workflow. `null` while it is open.',
    ),
});

/** GitHub or Jira text that names the person, which Mission Control's classifier judged to need them, or could not judge. */
export const mentionNeedsYouItemSchema = z.object({
  id: z.uuid(),
  kind: z.literal('mention'),
  mention: z.object({
    provider: z.string().min(1).describe('`github` or `jira`.'),
    externalId: z
      .string()
      .min(1)
      .describe('The provider’s id for it, which names it to dismiss it.'),
    author: z
      .string()
      .min(1)
      .describe(
        'How the provider shows who wrote it, so it is untrusted text to show as plain text.',
      ),
    excerpt: z
      .string()
      .min(1)
      .describe(
        'The start of what was written, so it is untrusted text to show as plain text.',
      ),
    url: z
      .url({ protocol: /^https$/u })
      .describe('The comment, review or description on its provider.'),
    subject: z
      .string()
      .min(1)
      .describe(
        'The issue, pull request or ticket it was written on, so it is untrusted text to show as plain text.',
      ),
    urgency: z
      .int()
      .min(1)
      .max(5)
      .describe('How soon it needs the person, 1 to 5. Higher is sooner.'),
  }),
  openedAt: timestampSchema.describe('When Mission Control raised the item.'),
  resolvedAt: timestampSchema
    .nullable()
    .describe(
      'When a later version of the mention no longer names the person, or it was hidden. `null` while it is open.',
    ),
});

/** An artifact an agent made for the person without asking anything, which Needs you lists quietly after everything else and does not count. */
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
      'When the person opened the artifact or dismissed the card. `null` while it is open.',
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

/** An item as Mission Control sent it, of any kind. `KnownNeedsYouItems` reads it as a `NeedsYouItem` when this build knows its kind. */
export const rawNeedsYouItemSchema = z.looseObject({ kind: z.string() });

/** `GET /api/needs-you` on Mission Control. Each item is read on its own by `KnownNeedsYouItems`, because an item of a kind this build does not know must not stop the others from showing. */
export const needsYouItemsSchema = z.object({
  items: z
    .array(rawNeedsYouItemSchema)
    .describe('Open items, newest first, at most the 100 newest.'),
});

export type RawNeedsYouItem = z.infer<typeof rawNeedsYouItemSchema>;
export type NeedsYouQuestion = z.infer<typeof needsYouQuestionSchema>;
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
