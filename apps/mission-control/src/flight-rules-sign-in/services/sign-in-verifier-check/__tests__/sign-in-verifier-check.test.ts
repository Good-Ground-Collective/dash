import { describe, expect, it } from 'vitest';

import { signInVerifierCheck } from '#src/flight-rules-sign-in/services/sign-in-verifier-check/sign-in-verifier-check.ts';

describe('Sha256SignInVerifierCheck', () => {
  it('matches the example verifier and challenge of RFC 7636', () => {
    expect(
      signInVerifierCheck.matches({
        verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
        challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      }),
    ).toBe(true);
  });
});
