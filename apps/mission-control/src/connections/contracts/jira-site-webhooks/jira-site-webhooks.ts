import { z } from 'zod';

/** A site's webhook as the web may know it. The secret never leaves Mission Control. */
export const jiraSiteWebhookSchema = z.discriminatedUnion('registered', [
  z.object({ registered: z.literal(false) }),
  z.object({
    registered: z.literal(true),
    lastDeliveryAt: z.iso
      .datetime({ offset: true })
      .nullable()
      .describe('When Jira last delivered, or null before its first delivery.'),
    lastDeliveryEvent: z
      .string()
      .nullable()
      .describe('The event of the last delivery, such as jira:issue_updated.'),
  }),
]);

export type JiraSiteWebhook = z.infer<typeof jiraSiteWebhookSchema>;
