import { createHash } from 'node:crypto';

export interface TokenDigest {
  /** What is stored in place of a high-entropy one-time token, to find it again when the token comes back. */
  of(token: string): string;
}

export class Sha256TokenDigest implements TokenDigest {
  of(token: string): string {
    return createHash('sha256').update(token).digest('base64url');
  }
}

export const tokenDigest: TokenDigest = new Sha256TokenDigest();
