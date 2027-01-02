import { describe, expect, it } from 'vitest';

import { SignedSignInProtection } from '#src/flight-rules-sign-in/services/sign-in-protection/signed-sign-in-protection.ts';

const protection = new SignedSignInProtection({
  secret: 'test-secret-that-is-at-least-32-characters',
});

describe('SignedSignInProtection', () => {
  it('reveals the text it protected, which anyone can also decode', () => {
    const value = protection.protect('text to keep whole');
    const [body = ''] = value.split('.');

    expect(protection.reveal(value)).toBe('text to keep whole');
    expect(Buffer.from(body, 'base64url').toString('utf8')).toBe(
      'text to keep whole',
    );
  });
});
