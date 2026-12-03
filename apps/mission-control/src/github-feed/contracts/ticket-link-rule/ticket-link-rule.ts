import { z } from 'zod';

/** The stand-in a ticket link rule's URL template has for the ticket's number. */
export const ticketNumberPlaceholder = '<num>';

/** The start of a ticket key as a team writes it, such as `ABC-`. */
export const ticketKeyPrefixSchema = z
  .string()
  .trim()
  .min(1, 'Enter the prefix tickets start with, such as ABC-.')
  .max(40, 'must be 40 characters or fewer')
  .regex(
    /^[A-Za-z0-9_-]+$/u,
    'may only contain letters, digits, hyphens and underscores',
  );

/** An `https://` address with `<num>` where the ticket's number goes, once. */
export const ticketUrlTemplateSchema = z
  .string()
  .trim()
  .min(1, 'Enter the address of a ticket with <num> where its number goes.')
  .max(500, 'must be 500 characters or fewer')
  .refine((template) => template.startsWith('https://'), {
    message: 'must start with https://',
  })
  .refine((template) => template.split(ticketNumberPlaceholder).length === 2, {
    message: `must contain ${ticketNumberPlaceholder} exactly once`,
  })
  .refine(
    (template) =>
      /^https:\/\/[^/?#]+[/?#]/u.test(
        template.split(ticketNumberPlaceholder)[0] ?? '',
      ),
    { message: `must have ${ticketNumberPlaceholder} after the host` },
  )
  .refine(
    (template) => URL.canParse(template.replace(ticketNumberPlaceholder, '1')),
    { message: 'must be a valid web address' },
  );

export const ticketLinkRuleDraftSchema = z.object({
  prefix: ticketKeyPrefixSchema,
  urlTemplate: ticketUrlTemplateSchema,
});

export const ticketLinkRuleSchema = ticketLinkRuleDraftSchema.extend({
  id: z.uuid(),
});

export const ticketLinkRulesSchema = z.object({
  rules: z
    .array(ticketLinkRuleSchema)
    .describe('Oldest first. Each prefix appears once.'),
});

export const ticketLinkConnectionParamsSchema = z.object({
  connectionId: z.uuid(),
});

export const ticketLinkRuleParamsSchema =
  ticketLinkConnectionParamsSchema.extend({ ruleId: z.uuid() });

export type TicketLinkRuleDraft = z.infer<typeof ticketLinkRuleDraftSchema>;
export type TicketLinkRule = z.infer<typeof ticketLinkRuleSchema>;
export type TicketLinkRules = z.infer<typeof ticketLinkRulesSchema>;
