import { z } from 'zod';

export const ticketLinkRuleSchema = z.object({
  id: z.string(),
  prefix: z
    .string()
    .describe('The start of the ticket keys the rule reads, such as `ABC-`.'),
  urlTemplate: z
    .string()
    .describe(
      'The `https://` address of a ticket, with `<num>` where its number goes.',
    ),
});

/** What `GET`, `POST` and `DELETE …/ticket-links` on Mission Control answer: the connection's whole list, oldest first. */
export const ticketLinkRulesSchema = z.object({
  rules: z.array(ticketLinkRuleSchema),
});

export type TicketLinkRule = z.infer<typeof ticketLinkRuleSchema>;
export type TicketLinkRules = z.infer<typeof ticketLinkRulesSchema>;
