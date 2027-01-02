import { z } from 'zod';

/** The SHA256 hash of a verifier, in base64url. */
export const signInChallengeSchema = z.string().regex(/^[\w-]{43}$/u);

/** The secret the computer that starts a sign-in keeps: an RFC 7636 code verifier. */
export const signInVerifierSchema = z.string().regex(/^[\w.~-]{43,128}$/u);
