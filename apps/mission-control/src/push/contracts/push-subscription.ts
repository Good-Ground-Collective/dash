import { z } from 'zod';

import { PushEndpoints } from '#src/push/definitions/push-endpoints/push-endpoints.ts';

const base64UrlSchema = z
  .string()
  .regex(/^[\w-]+={0,2}$/u)
  .max(128);

class SubscriptionKeys {
  static decoded(value: string): Buffer {
    return Buffer.from(value, 'base64url');
  }
}

const endpointSchema = z
  .url({ protocol: /^https$/u })
  .max(2048)
  .refine(
    (value) => PushEndpoints.isAllowed(value),
    'Expected the https address of a known push service',
  )
  .describe(
    "The push service's address for this browser. It uniquely identifies the browser's subscription",
  );

const p256dhSchema = base64UrlSchema
  .refine((value) => {
    const bytes = SubscriptionKeys.decoded(value);
    return bytes.length === 65 && bytes[0] === 0x04;
  }, 'Expected an uncompressed P-256 public key: 65 bytes starting with 0x04')
  .describe("The browser's public encryption key");

const authSchema = base64UrlSchema
  .refine(
    (value) => SubscriptionKeys.decoded(value).length === 16,
    'Expected a 16-byte authentication secret',
  )
  .describe("The browser's authentication secret");

/** A browser's `PushSubscription` as `toJSON()` gives it. Unknown members, such as `expirationTime`, are ignored. */
export const pushSubscriptionSchema = z.object({
  endpoint: endpointSchema,
  keys: z.object({
    p256dh: p256dhSchema,
    auth: authSchema,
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
