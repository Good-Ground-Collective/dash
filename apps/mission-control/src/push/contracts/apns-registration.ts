import { z } from 'zod';

import { apnsEnvironments } from '#src/push/definitions/apns-environments/apns-environments.ts';

/** What the iPhone app sends to register for native push. Apple says token length may change, so the length bounds are generous. */
export const apnsRegistrationSchema = z.object({
  token: z
    .string()
    .toLowerCase()
    .regex(/^[0-9a-f]+$/iu, 'Expected a hexadecimal token')
    .min(32)
    .max(200)
    .describe(
      "The device's APNs token, as hexadecimal. Stored in lowercase, and held by one device at a time",
    ),
  environment: z
    .enum(apnsEnvironments)
    .describe(
      'The Apple push service the token was issued by: sandbox for development builds, production for App Store and TestFlight builds',
    ),
});

export type ApnsRegistrationInput = z.infer<typeof apnsRegistrationSchema>;
