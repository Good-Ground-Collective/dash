import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { Refusal } from '#src/flight-rules-sign-in/__tests__/support/refusal/refusal.ts';
import { VersionedSignInEnvelope } from '#src/flight-rules-sign-in/services/sign-in-envelope/sign-in-envelope.ts';
import { SignedSignInProtection } from '#src/flight-rules-sign-in/services/sign-in-protection/signed-sign-in-protection.ts';

const protection = new SignedSignInProtection({
  secret: 'test-secret-that-is-at-least-32-characters',
});
const envelope = new VersionedSignInEnvelope({
  purpose: 'ticket',
  contents: z.object({ code: z.string() }),
  lifetimeSeconds: null,
  protection,
});
const wrapped = {
  purpose: 'ticket',
  version: 1,
  expiresAt: null,
  contents: { code: 'atlassian-code' },
};

describe('VersionedSignInEnvelope', () => {
  it('opens contents wrapped for its purpose and version', () => {
    const value = protection.protect(JSON.stringify(wrapped));

    expect(envelope.open(value)).toStrictEqual(wrapped.contents);
  });

  it.each([
    {
      name: 'another purpose under the same protection',
      text: JSON.stringify({ ...wrapped, purpose: 'login' }),
    },
    {
      name: 'another version',
      text: JSON.stringify({ ...wrapped, version: 2 }),
    },
    {
      name: 'contents of the wrong shape',
      text: JSON.stringify({ ...wrapped, contents: { code: 7 } }),
    },
    { name: 'text that is not JSON', text: '{"code":"atlassian-code"' },
  ])('refuses $name without saying why', ({ text }) => {
    const value = protection.protect(text);

    expect(Refusal.of(() => envelope.open(value))).toStrictEqual(
      Refusal.unexplained(),
    );
  });
});
