import { describe, expect, it } from 'vitest';

import { AesGcmJiraAppLoginSeal } from '#src/jira-app/services/jira-app-login-seal/jira-app-login-seal.ts';

const seal = new AesGcmJiraAppLoginSeal({ tokenSecret: 'a'.repeat(32) });

describe('AesGcmJiraAppLoginSeal', () => {
  const sealed = seal.seal({ installationId: 'one', login: 'the-login' });

  it('opens a login for the install it was sealed to, without storing its text', () => {
    expect(sealed).not.toContain('the-login');
    expect(seal.open({ installationId: 'one', sealed })).toBe('the-login');
  });

  it('opens nothing for another install', () => {
    expect(seal.open({ installationId: 'two', sealed })).toBeNull();
  });

  it('opens nothing after the token secret changed', () => {
    const changed = new AesGcmJiraAppLoginSeal({
      tokenSecret: 'b'.repeat(32),
    });

    expect(changed.open({ installationId: 'one', sealed })).toBeNull();
  });
});
