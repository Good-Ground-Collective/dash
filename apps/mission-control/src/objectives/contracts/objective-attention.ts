import { z } from 'zod';

export const objectiveAttentionParamsSchema = z.object({
  id: z.string().min(1).max(200),
});

const ticketRefSchema = z
  .string()
  .min(1)
  .describe(
    'The ticket as a person reads it: `owner/repo#N` for GitHub and the key for Jira.',
  );

export const attentionBlockerSchema = z.object({
  id: z.string().min(1).describe('The blocker’s own id in the tracker.'),
  ref: ticketRefSchema,
  title: z.string().min(1).describe('The blocker’s title.'),
});

export const blockedReasonSchema = z.object({
  kind: z.literal('blocked').describe('An unfinished ticket blocks this one.'),
  by: z
    .array(attentionBlockerSchema)
    .min(1)
    .describe(
      'The unfinished blockers Dash stores, which may sit outside the objective.',
    ),
});

export const overdueReasonSchema = z.object({
  kind: z.literal('overdue').describe('The due date has passed.'),
  dueDate: z.iso.date().describe('The day the ticket was due.'),
  days: z
    .int()
    .positive()
    .describe('Calendar days from the due date to today, where the person is.'),
});

export const idleReasonSchema = z.object({
  kind: z
    .literal('idle')
    .describe('In progress or in review with no tracker update for a while.'),
  since: z.iso
    .datetime({ offset: true })
    .describe('When the tracker last saw the ticket updated.'),
  workingDays: z
    .int()
    .positive()
    .describe(
      'Monday to Friday days since then, counted where the person is, today included.',
    ),
});

export const attentionReasonSchema = z.discriminatedUnion('kind', [
  blockedReasonSchema,
  overdueReasonSchema,
  idleReasonSchema,
]);

export const attentionTicketSchema = z.object({
  id: z.string().min(1).describe('The ticket’s own id in the tracker.'),
  title: z.string().min(1).describe('The ticket’s title.'),
  url: z.url().describe('The ticket in its tracker.'),
  ref: ticketRefSchema,
  epicId: z.string().min(1).describe('The epic that holds the ticket.'),
  epicTitle: z.string().min(1).describe('That epic’s title.'),
});

export const attentionItemSchema = z.object({
  ticket: attentionTicketSchema.describe('The ticket that is stuck.'),
  reasons: z
    .array(attentionReasonSchema)
    .min(1)
    .describe('Every reason it is listed: blocked, then overdue, then idle.'),
});

export const incompleteEpicSchema = z.object({
  epicId: z.string().min(1).describe('An epic whose list may be short.'),
  epicTitle: z.string().min(1).describe('That epic’s title.'),
  read: z
    .int()
    .nonnegative()
    .describe('How many of the epic’s tickets Dash stores.'),
  total: z
    .int()
    .nonnegative()
    .nullable()
    .describe(
      'How many tickets the tracker holds in the epic, or null when Dash does not know.',
    ),
});

/** `GET /objectives/:id/attention`: what is stuck in one initiative or epic. */
export const objectiveAttentionSchema = z.object({
  items: z
    .array(attentionItemSchema)
    .describe(
      'Stuck tickets: blocked first, then overdue, then idle, each group by epic and position.',
    ),
  incomplete: z
    .array(incompleteEpicSchema)
    .describe('The epics the list may be missing tickets of.'),
});

export type ObjectiveAttentionReport = z.infer<typeof objectiveAttentionSchema>;
export type AttentionItem = z.infer<typeof attentionItemSchema>;
export type AttentionReason = z.infer<typeof attentionReasonSchema>;
export type BlockedReason = z.infer<typeof blockedReasonSchema>;
export type OverdueReason = z.infer<typeof overdueReasonSchema>;
export type IdleReason = z.infer<typeof idleReasonSchema>;
export type IncompleteEpic = z.infer<typeof incompleteEpicSchema>;
