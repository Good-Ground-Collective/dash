import { createHash, timingSafeEqual } from 'node:crypto';

import { signInVerifierSchema } from '#src/flight-rules-sign-in/contracts/sign-in-challenge.ts';

export interface SignInVerifierCheck {
  /** Whether `verifier` is well formed and hashes to `challenge`, which must be 43 base64url characters. */
  matches(props: { verifier: string; challenge: string }): boolean;
}

/** Compares the verifier's SHA256 hash with the challenge in constant time. */
export class Sha256SignInVerifierCheck implements SignInVerifierCheck {
  matches(props: { verifier: string; challenge: string }): boolean {
    const verifier = signInVerifierSchema.safeParse(props.verifier);
    if (!verifier.success) {
      return false;
    }

    const hash = createHash('sha256').update(verifier.data).digest('base64url');
    return timingSafeEqual(Buffer.from(hash), Buffer.from(props.challenge));
  }
}

export const signInVerifierCheck: SignInVerifierCheck =
  new Sha256SignInVerifierCheck();
