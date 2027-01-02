import { z } from 'zod';

import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import { SignInRefusedError } from '#src/flight-rules-sign-in/errors.ts';
import type { SignInProtection } from '#src/flight-rules-sign-in/services/sign-in-protection/sign-in-protection.ts';

const sealedSignInProtectionPropsSchema = z.object({
  secret: z.string(),
  context: z
    .string()
    .describe('What the value is for. It opens under no other context.'),
});

/**
 * Encrypts with the token cipher, so the value can't be read without the secret. The cipher
 * decodes base64url leniently, so a part that is not the canonical encoding of its bytes is
 * refused here: otherwise some changed values would still open.
 */
export class SealedSignInProtection implements SignInProtection {
  private readonly cipher: AesGcmTokenCipher;
  private readonly context: string;

  constructor(props: z.input<typeof sealedSignInProtectionPropsSchema>) {
    const parsed = sealedSignInProtectionPropsSchema.parse(props);
    this.cipher = new AesGcmTokenCipher({ secret: parsed.secret });
    this.context = parsed.context;
  }

  protect(text: string): string {
    return this.cipher.seal({ plaintext: text, context: this.context });
  }

  reveal(value: string): string {
    const [, ...encoded] = value.split('.');
    if (
      encoded.some(
        (part) => Buffer.from(part, 'base64url').toString('base64url') !== part,
      )
    ) {
      throw new SignInRefusedError();
    }

    return this.cipher.open({ sealed: value, context: this.context });
  }
}
