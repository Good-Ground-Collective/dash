import { z } from 'zod';

/** A bench id appears in URLs, so it is a slug. The same rule Mission Control applies. */
export const benchIdSchema = z
  .string()
  .trim()
  .min(1, 'Enter a bench ID.')
  .max(100, 'Use at most 100 characters.')
  .regex(/^[\w.-]+$/u, 'Use letters, digits, dots, dashes and underscores.')
  .refine(
    (value) => !/^\.+$/u.test(value),
    'Add a letter, digit, dash or underscore: dots alone would be read as a path.',
  );

/** What a person types from the bench's screen: `KXQF-7HPM` in any case, with or without the dash. */
export const typedPairingCodeSchema = z
  .string()
  .transform((value) => value.replaceAll(/[^a-zA-Z0-9]/gu, '').toUpperCase())
  .pipe(
    z
      .string()
      .regex(
        /^[A-HJ-NP-Z2-9]{8}$/u,
        'Enter the 8 characters the bench shows, such as KXQF-7HPM.',
      ),
  );

export const pairingStatusSchema = z.enum(['pending', 'approved', 'denied']);

export const pairingLookupSchema = z.object({
  userCode: z.string(),
  status: pairingStatusSchema,
  expiresAt: z.coerce.date(),
});

export const pairingApprovalSchema = z.object({
  userCode: z.string(),
  benchId: benchIdSchema,
  harnessUpdate: z.boolean(),
  tasks: z.boolean(),
});

export type PairingLookup = z.infer<typeof pairingLookupSchema>;
export type PairingApproval = z.infer<typeof pairingApprovalSchema>;
