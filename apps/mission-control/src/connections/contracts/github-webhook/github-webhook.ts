import { z } from 'zod';

/** The GitHub App's webhook as the web may know it. */
export const githubWebhookSchema = z.object({
  appUrl: z.url().describe('The App’s page on GitHub.'),
  lastDeliveryAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('When GitHub last delivered, or null when no delivery is kept.'),
  lastEvent: z
    .string()
    .nullable()
    .describe('The event of the last delivery, such as pull_request.'),
});

export type GithubWebhook = z.infer<typeof githubWebhookSchema>;
