import { z } from 'zod';

export const maxLinkedTickets = 5;

export const linkedTicketSchema = z.object({
  key: z
    .string()
    .min(1)
    .describe('The ticket key as the pull request writes it, such as ABC-8.'),
  url: z.url().describe('Where the ticket lives, from its rule’s template.'),
  host: z.string().min(1).describe('The host of the ticket’s address.'),
});

export const ticketLinksSchema = z.object({
  links: z
    .array(linkedTicketSchema)
    .max(maxLinkedTickets)
    .describe(
      'Tickets the title mentions first, then the description, without repeats.',
    ),
  hasRules: z
    .boolean()
    .describe(
      'Whether the pull request’s connection has any ticket link rules.',
    ),
});

export type LinkedTicket = z.infer<typeof linkedTicketSchema>;
export type TicketLinks = z.infer<typeof ticketLinksSchema>;
