import { z } from 'zod';

export const maxMentionedTickets = 5;

export const mentionedTicketSchema = z.object({
  key: z
    .string()
    .min(1)
    .describe('The ticket key as the pull request writes it, such as ABC-8.'),
  url: z.url().describe('Where the ticket lives, from its rule’s template.'),
  host: z.string().min(1).describe('The host of the ticket’s address.'),
});

export const ticketLinksSchema = z.object({
  links: z
    .array(mentionedTicketSchema)
    .max(maxMentionedTickets)
    .describe(
      'Tickets the title mentions first, then the description, without repeats.',
    ),
  hasRules: z
    .boolean()
    .describe(
      'Whether the pull request’s connection has any ticket link rules.',
    ),
});

export type MentionedTicket = z.infer<typeof mentionedTicketSchema>;
export type TicketLinks = z.infer<typeof ticketLinksSchema>;
