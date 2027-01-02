import { describe, expect, it } from 'vitest';

import { SealedTokenError } from '#src/connections/errors.ts';
import { SealedSignInProtection } from '#src/flight-rules-sign-in/services/sign-in-protection/sealed-sign-in-protection.ts';

const secret = 'test-secret-that-is-at-least-32-characters';

describe('SealedSignInProtection', () => {
  it('does not reveal a value protected for another context', () => {
    const value = new SealedSignInProtection({
      secret,
      context: 'one',
    }).protect('text');
    const other = new SealedSignInProtection({ secret, context: 'two' });

    expect(() => other.reveal(value)).toThrow(SealedTokenError);
  });
});
