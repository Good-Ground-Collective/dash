import { z } from 'zod';

import { signInChallengeSchema } from '#src/flight-rules-sign-in/contracts/sign-in-challenge.ts';

export const signInLoginSchema = z.object({
  loginId: z.uuid(),
  appId: z.string().min(1).describe('The Atlassian app the login is for.'),
  challenge: signInChallengeSchema,
  refreshToken: z.string().min(1),
  issuedAt: z.number().int().describe('In seconds since the Unix epoch.'),
});

export type SignInLoginContents = z.infer<typeof signInLoginSchema>;
