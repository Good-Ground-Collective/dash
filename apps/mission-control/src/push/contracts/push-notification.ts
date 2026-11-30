import { z } from 'zod';

/** What the service worker receives and shows. */
export const pushNotificationSchema = z.object({
  title: z.string().describe("The agent's name, or what needs attention"),
  body: z.string().describe('The question, trimmed, or what happened'),
  url: z.url().describe('Where a click on the notification opens Dash'),
});

export type PushNotification = z.infer<typeof pushNotificationSchema>;
