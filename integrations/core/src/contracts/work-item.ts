import { z } from 'zod';

import { webUrlSchema } from '#src/contracts/activity-feed-records.ts';
import { externalRecordSchema } from '#src/contracts/external-record.ts';

export const workItemStateSchema = z.enum(['open', 'closed']);

export const workItemStageSchema = z
  .enum(['todo', 'doing', 'review', 'verification', 'done', 'wont_do'])
  .describe(
    'Where the work stands in Dash’s six stages. `verification` is work awaiting QA or release, which counts as done in progress but is still open. `wont_do` is work the tracker closed without doing it, so it counts toward no progress.',
  );

export const statusCategorySchema = z
  .enum(['new', 'indeterminate', 'done'])
  .describe(
    'A tracker’s own grouping of statuses, as Jira’s status categories.',
  );

export const prioritySchema = z.enum(['P1', 'P2', 'P3']);

export const sandboxMarkSchema = z
  .enum(['host', 'container'])
  .describe(
    'Where a tracker item’s body says its work runs. Only these exact words are marks.',
  );

/** Reads the mark from the parsed YAML of a body’s LLM Context block, null for anything that isn’t a mapping with a known `sandbox`. */
export const contextSandboxMarkSchema = z
  .object({ sandbox: sandboxMarkSchema })
  .transform(({ sandbox }) => sandbox)
  .nullable()
  .catch(null);

const trackedItemSchema = externalRecordSchema.extend({
  title: z.string().min(1),
  state: workItemStateSchema,
  statusName: z
    .string()
    .min(1)
    .describe('The tracker’s own name for the status, such as “In Review”.'),
  stage: workItemStageSchema,
  statusCategory: statusCategorySchema
    .nullable()
    .default(null)
    .describe(
      'The category the tracker puts the status in. Null for a tracker with no categories, such as GitHub.',
    ),
  priority: prioritySchema
    .nullable()
    .describe('Null when the tracker has no priority for the item.'),
  dueDate: z.iso
    .date()
    .nullable()
    .describe('Null when the tracker has no due date for the item.'),
  lastActivityAt: z.iso
    .datetime({ offset: true })
    .describe('The most recent change to the item or its comments.'),
  scopeKey: z
    .string()
    .nullable()
    .default(null)
    .describe(
      'Which tracker mapping the item follows, such as `github:<owner>` or `jira:<site>/<KEY>`. Null when it follows none, as for a GitHub Project.',
    ),
  labels: z
    .array(z.string())
    .default([])
    .describe(
      'The name of every label read on the item. Empty when it has none, or the provider doesn’t read them.',
    ),
  projectStatus: z
    .string()
    .nullable()
    .default(null)
    .describe(
      'The Project’s Status option as the tracker spells it, before `statusName` is worked out. Null when there is none.',
    ),
  sandbox: sandboxMarkSchema
    .nullable()
    .optional()
    .describe(
      'The mark in the item’s own body. Null or absent when it has none.',
    ),
});

export const objectiveEngineerSchema = z.object({
  name: z.string().min(1).describe('The engineer’s display name.'),
  avatarUrl: webUrlSchema
    .nullable()
    .describe('Null when the tracker has no avatar.'),
  source: z
    .enum(['jira-epic', 'jira-idea', 'github-assignee'])
    .describe(
      'Where the tracker found the engineer: the Jira epic’s own Engineer field, the Jira idea’s, or a GitHub assignee.',
    ),
  inherited: z
    .boolean()
    .describe(
      'True only when a Jira epic took its idea’s Engineer because its own was empty.',
    ),
});

/** The most characters an objective's description keeps; providers truncate to it. */
export const objectiveDescriptionMaxLength = 20000;

const objectiveDetailFields = {
  description: z
    .string()
    .max(objectiveDescriptionMaxLength)
    .nullable()
    .default(null)
    .describe(
      'The objective’s description as Markdown, truncated to 20,000 characters by the provider. Null when the tracker has none.',
    ),
  engineer: objectiveEngineerSchema
    .nullable()
    .default(null)
    .describe(
      'The person building the objective. Null when the tracker names none, as for a GitHub Project, which has no assignee field.',
    ),
};

export const initiativeSchema = trackedItemSchema
  .extend(objectiveDetailFields)
  .extend({
    level: z.literal('initiative'),
  });

export const epicSchema = trackedItemSchema
  .extend(objectiveDetailFields)
  .extend({
    level: z.literal('epic'),
    initiativeIds: z
      .array(z.string().min(1))
      .describe(
        'External IDs of the initiatives the epic sits in. A tracker may place one epic in several.',
      ),
  });

export const ticketSchema = trackedItemSchema.extend({
  level: z.literal('ticket'),
  priorityRaw: z
    .string()
    .min(1)
    .nullable()
    .optional()
    .describe(
      'The tracker’s own name for the ticket’s value in `priorityFieldId`. Null when it has none.',
    ),
  priorityFieldId: z
    .string()
    .min(1)
    .optional()
    .describe(
      'The tracker’s field `priorityRaw` was read from. Absent when the tracker reports no raw value, so `priority` stands.',
    ),
  epicId: z
    .string()
    .min(1)
    .nullable()
    .describe(
      'External ID of the parent epic. Null when the ticket has no epic.',
    ),
  position: z
    .int()
    .nonnegative()
    .nullable()
    .describe(
      'Where the ticket sits among its epic’s tickets, from 0. Null when the ticket has no epic.',
    ),
  assignees: z
    .array(z.string().min(1))
    .default([])
    .describe('Handles of the people the ticket is assigned to, if any.'),
  blockedByIds: z
    .array(z.string().min(1))
    .default([])
    .describe(
      'External IDs of the items that block the ticket; GitHub reads at most the first 20 blockers. Empty when there are none, or the provider doesn’t read them.',
    ),
});

export const workItemSchema = z.discriminatedUnion('level', [
  initiativeSchema,
  epicSchema,
  ticketSchema,
]);

export type WorkItemState = z.infer<typeof workItemStateSchema>;
export type WorkItemStage = z.infer<typeof workItemStageSchema>;
export type Priority = z.infer<typeof prioritySchema>;
export type SandboxMark = z.infer<typeof sandboxMarkSchema>;
export type ObjectiveEngineer = z.infer<typeof objectiveEngineerSchema>;
export type Initiative = z.infer<typeof initiativeSchema>;
export type Epic = z.infer<typeof epicSchema>;
export type Ticket = z.infer<typeof ticketSchema>;
export type WorkItem = z.infer<typeof workItemSchema>;
