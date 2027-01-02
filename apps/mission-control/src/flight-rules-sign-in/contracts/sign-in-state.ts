import { z } from 'zod';

import { signInChallengeSchema } from '#src/flight-rules-sign-in/contracts/sign-in-challenge.ts';

/** The port on the starting computer that the sign-in returns to. */
export const signInPortSchema = z.number().int().min(1024).max(65_535);

/** The `state` of the program that started the sign-in, handed back to it unchanged. */
export const signInCallerStateSchema = z.string().min(22).max(128);

export const signInNonceSchema = z.string().min(1);

export const signInStateSchema = z.object({
  port: signInPortSchema,
  challenge: signInChallengeSchema,
  callerState: signInCallerStateSchema,
  nonce: signInNonceSchema,
});

export type SignInStateContents = z.infer<typeof signInStateSchema>;

/** A new state, and the nonce it carries. */
export interface IssuedSignInState {
  state: string;
  nonce: string;
}
