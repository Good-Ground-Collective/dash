import { z } from 'zod';

export const publicKeyResponseSchema = z.object({
  publicKey: z
    .string()
    .min(1)
    .describe(
      'The key a browser subscribes with, in the unpadded base64url form push services use.',
    ),
});

export const pushNotificationSchema = z.object({
  title: z.string().describe("The agent's name, or what needs attention."),
  body: z.string().describe('The question, trimmed, or what happened.'),
  url: z.url().describe('Where a click on the notification opens Dash.'),
  image: z
    .url()
    .optional()
    .describe(
      'A picture to show with the notification, which browsers that cannot show one ignore.',
    ),
});

export type PushNotification = z.infer<typeof pushNotificationSchema>;

export const browserSubscriptionSchema = z.object({
  endpoint: z.url(),
  keys: z.object({ p256dh: z.string(), auth: z.string() }),
});

/** A browser's push subscription as `PushSubscription.toJSON()` reports it, which is the body Mission Control registers. */
export type BrowserSubscription = z.infer<typeof browserSubscriptionSchema>;
