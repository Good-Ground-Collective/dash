import { z } from 'zod';

import { signInChallengeSchema } from '#src/flight-rules-sign-in/contracts/sign-in-challenge.ts';
import {
  signInCallerStateSchema,
  signInPortSchema,
} from '#src/flight-rules-sign-in/contracts/sign-in-state.ts';

export const signInStartQuerySchema = z.object({
  port: z.string().regex(/^\d+$/u).transform(Number).pipe(signInPortSchema),
  challenge: signInChallengeSchema,
  state: signInCallerStateSchema,
});

export type SignInStartQuery = z.infer<typeof signInStartQuerySchema>;

/** What Atlassian sends back: its `code`, or an `error`. */
export const signInCallbackQuerySchema = z.object({
  state: z.string(),
  code: z.string().optional(),
  error: z.string().optional(),
});

export type SignInCallbackQuery = z.infer<typeof signInCallbackQuerySchema>;

export const signInTokenRequestSchema = z.object({
  ticket: z.string(),
  verifier: z.string(),
});

export type SignInTokenRequest = z.infer<typeof signInTokenRequestSchema>;

export const signInRenewalRequestSchema = signInTokenRequestSchema
  .pick({ verifier: true })
  .extend({ login: z.string().describe('The sealed login.') });

export type SignInRenewalRequest = z.infer<typeof signInRenewalRequestSchema>;

export const signInTokenAnswerSchema = z.object({
  accessToken: z.string(),
  expiresAt: z.string().describe('When the access token expires, ISO 8601.'),
  scope: z.string().describe('Space-separated.'),
  login: z.string().describe('The sealed login.'),
});

export type SignInTokenAnswer = z.infer<typeof signInTokenAnswerSchema>;
