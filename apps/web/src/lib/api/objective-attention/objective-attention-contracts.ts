import { z } from 'zod';
import { linkSchema } from '#lib/api/github-account-contracts.ts';

/** A ticket as a person reads it: `owner/repo#N` for GitHub and the key for Jira. */
const ticketRefSchema = z.string().min(1);

export const attentionReasonSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('blocked'),
    by: z
      .array(z.object({ ref: ticketRefSchema }))
      .min(1)
      .describe('The unfinished tickets that block this one.'),
  }),
  z.object({
    kind: z.literal('overdue'),
    days: z.int().positive().describe('Calendar days since the due date.'),
  }),
  z.object({
    kind: z.literal('idle'),
    workingDays: z
      .int()
      .positive()
      .describe('Monday to Friday days since the tracker saw an update.'),
  }),
]);

export const attentionItemSchema = z.object({
  ticket: z.object({
    id: z.string().min(1),
    title: z.string().min(1),
    url: linkSchema,
    ref: ticketRefSchema,
    epicTitle: z.string().min(1),
  }),
  reasons: z.array(attentionReasonSchema).min(1),
});

/** `GET /objectives/:id/attention`: what is stuck in one initiative or epic. */
export const objectiveAttentionSchema = z.object({
  items: z.array(attentionItemSchema),
  incomplete: z
    .array(
      z.object({
        epicId: z.string().min(1),
        epicTitle: z.string().min(1),
        read: z
          .int()
          .nonnegative()
          .describe('How many of the epic’s tickets Dash stores.'),
      }),
    )
    .describe('The epics the list may be missing tickets of.'),
});

export type ObjectiveAttentionReport = z.infer<typeof objectiveAttentionSchema>;
export type AttentionItem = z.infer<typeof attentionItemSchema>;
export type AttentionReason = z.infer<typeof attentionReasonSchema>;
export type BlockedReason = Extract<AttentionReason, { kind: 'blocked' }>;
