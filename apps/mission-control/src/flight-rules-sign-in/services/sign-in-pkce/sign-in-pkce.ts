import { createHash, createHmac, hkdfSync } from 'node:crypto';

import { z } from 'zod';

const keyInfo = 'dash/flight-rules-sign-in/pkce/v1';

const signInPkcePropsSchema = z.object({ secret: z.string().min(32) });

export interface SignInPkcePair {
  codeVerifier: string;
  codeChallenge: string;
}

export interface SignInPkce {
  /** The verifier and `S256` challenge of the sign-in whose state carries `nonce`. */
  pairFor(nonce: string): SignInPkcePair;
}

/**
 * The PKCE pair Mission Control sends Atlassian. The nonce is public, so the verifier is its
 * HMAC under a key derived from the secret, and nothing has to be stored between the two calls.
 */
export class HmacSignInPkce implements SignInPkce {
  private readonly key: Buffer;

  constructor(props: z.input<typeof signInPkcePropsSchema>) {
    const { secret } = signInPkcePropsSchema.parse(props);
    this.key = Buffer.from(
      hkdfSync('sha256', secret, Buffer.alloc(0), keyInfo, 32),
    );
  }

  pairFor(nonce: string): SignInPkcePair {
    const codeVerifier = createHmac('sha256', this.key)
      .update(nonce)
      .digest('base64url');
    const codeChallenge = createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');
    return { codeVerifier, codeChallenge };
  }
}
