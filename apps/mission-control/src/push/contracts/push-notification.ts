import { z } from 'zod';

import { notificationCategories } from '#src/push/definitions/notification-categories/notification-categories.ts';

/** What the service worker receives and shows. */
export const pushNotificationSchema = z.object({
  title: z.string().describe("The agent's name, or what needs attention"),
  body: z.string().describe('The question, trimmed, or what happened'),
  url: z.url().describe('Where a click on the notification opens Dash'),
  image: z
    .url()
    .optional()
    .describe(
      'A picture shown with the notification by browsers that support one, such as the thumbnail of the artifact a question is about',
    ),
  itemId: z
    .string()
    .optional()
    .describe('The Needs you item the notification is about'),
  questionId: z
    .string()
    .optional()
    .describe('The question the notification is about, when it is about one'),
  kind: z.string().optional().describe("The item's kind"),
  category: z
    .enum(notificationCategories)
    .optional()
    .describe('Which buttons the iPhone app offers on the notification'),
  threadId: z
    .string()
    .optional()
    .describe('Groups the notifications of one agent session together'),
  collapseId: z
    .string()
    .optional()
    .describe(
      'A newer notification with the same id replaces the older one instead of stacking',
    ),
  expiresAt: z.iso
    .datetime()
    .optional()
    .describe('When the notification stops being worth showing'),
  answer: z
    .object({
      questionId: z.string(),
      options: z.array(z.string()),
    })
    .optional()
    .describe(
      'The options of a single-select question, which the app offers as buttons',
    ),
});

export type PushNotification = z.infer<typeof pushNotificationSchema>;
