import { z } from 'zod';

/** The changes to an issue that make Dash read the site again. */
export const jiraWebhookEvents = [
  'jira:issue_created',
  'jira:issue_updated',
  'jira:issue_deleted',
];

/**
 * The body of a create or a replace, with an empty JQL filter so every issue of the site delivers.
 */
export const jiraAdminWebhookBodySchema = z
  .object({ name: z.string(), url: z.url(), secret: z.string().min(1) })
  .transform((webhook) => ({
    ...webhook,
    events: jiraWebhookEvents,
    filters: { 'issue-related-events-section': '' },
    excludeBody: false,
  }));

/** Jira names a webhook only by the last segment of its own `self` address. */
const webhookIdSchema = z
  .url()
  .transform((self) => new URL(self).pathname.split('/').at(-1) ?? '')
  .pipe(z.string().regex(/^\d+$/u));

export const jiraCreatedWebhookSchema = z
  .object({ self: webhookIdSchema })
  .transform(({ self }) => ({ webhookId: self }));

export const jiraAdminWebhookSchema = z
  .object({
    self: webhookIdSchema,
    name: z.string(),
    url: z.string(),
    events: z.array(z.string()),
  })
  .transform(({ self, ...webhook }) => ({ webhookId: self, ...webhook }));
