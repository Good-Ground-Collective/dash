import { z } from 'zod';

const base64UrlSchema = z
  .string()
  .regex(/^[\w-]+={0,2}$/u)
  .max(256);

const endpointSchema = z
  .url({ protocol: /^https$/u })
  .max(2048)
  .describe(
    "The push service's address for this browser. It uniquely identifies the browser's subscription",
  );

/** A browser's `PushSubscription` as `toJSON()` gives it. Unknown members, such as `expirationTime`, are ignored. */
export const pushSubscriptionSchema = z.object({
  endpoint: endpointSchema,
  keys: z.object({
    p256dh: base64UrlSchema.describe("The browser's public encryption key"),
    auth: base64UrlSchema.describe("The browser's authentication secret"),
  }),
});

export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export const pushUnsubscribeSchema = z.object({ endpoint: endpointSchema });

export const pushPublicKeySchema = z.object({
  publicKey: z
    .string()
    .describe('The VAPID public key a browser subscribes with'),
});

/** A stored subscription as delivery uses it. */
export interface PushTarget {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}
