import { z } from 'zod';

import { signInChallengeSchema } from '#src/flight-rules-sign-in/contracts/sign-in-challenge.ts';
import { signInNonceSchema } from '#src/flight-rules-sign-in/contracts/sign-in-state.ts';

export const signInTicketSchema = z.object({
  code: z.string().min(1).describe("Atlassian's authorization code."),
  challenge: signInChallengeSchema,
  nonce: signInNonceSchema.describe(
    'The nonce of the state the ticket came from.',
  ),
});

export type SignInTicketContents = z.infer<typeof signInTicketSchema>;
