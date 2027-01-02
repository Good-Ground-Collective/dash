import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

import { z } from 'zod';

import { SignInRefusedError } from '#src/flight-rules-sign-in/errors.ts';
import type { SignInProtection } from '#src/flight-rules-sign-in/services/sign-in-protection/sign-in-protection.ts';

const keyInfo = 'dash/flight-rules-sign-in/state/v1';

const signedSignInProtectionPropsSchema = z.object({ secret: z.string() });

/**
 * Signs with HMAC-SHA256, under a key derived with HKDF from the secret. The value reads
 * `<body>.<signature>` in base64url, so anyone can read it.
 */
export class SignedSignInProtection implements SignInProtection {
  private readonly key: Buffer;

  constructor(props: z.input<typeof signedSignInProtectionPropsSchema>) {
    const { secret } = signedSignInProtectionPropsSchema.parse(props);
    this.key = Buffer.from(
      hkdfSync('sha256', secret, Buffer.alloc(0), keyInfo, 32),
    );
  }

  protect(text: string): string {
    const body = Buffer.from(text, 'utf8').toString('base64url');
    return `${body}.${this.sign(body)}`;
  }

  reveal(value: string): string {
    const [body, signature, ...rest] = value.split('.');
    if (body === undefined || signature === undefined || rest.length > 0) {
      throw new SignInRefusedError();
    }

    const expected = Buffer.from(this.sign(body), 'utf8');
    const given = Buffer.from(signature, 'utf8');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new SignInRefusedError();
    }

    return Buffer.from(body, 'base64url').toString('utf8');
  }

  private sign(body: string): string {
    return createHmac('sha256', this.key).update(body).digest('base64url');
  }
}
