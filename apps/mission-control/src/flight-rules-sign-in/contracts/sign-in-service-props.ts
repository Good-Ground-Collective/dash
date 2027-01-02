import { z } from 'zod';

export const signInClockSchema = z
  .custom<() => Date>((value) => value instanceof Function)
  .default(() => () => new Date())
  .describe('The clock expiry and issue times are measured on, set by tests.');

/** What each of the three sign-in values is made with. */
export const signInServicePropsSchema = z.object({
  secret: z
    .string()
    .min(32)
    .describe('The secret the sign-in service signs and seals with.'),
  now: signInClockSchema,
});

export type SignInServiceProps = z.input<typeof signInServicePropsSchema>;
