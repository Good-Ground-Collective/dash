import { describe, expect, it } from 'vitest';
import { sessionCookie } from '#lib/server/session-cookie.ts';

describe('SessionCookie', () => {
  it('finds the host-prefixed and plain Better Auth cookies', () => {
    for (const name of [
      '__Host-better-auth.session_token',
      'better-auth.session_token',
    ]) {
      const cookies = new Map([[name, 'token']]);
      expect(sessionCookie.isPresent({ get: (key) => cookies.get(key) })).toBe(
        true,
      );
    }
  });

  it('lists only the host-prefixed and plain names', () => {
    expect(sessionCookie.names).toEqual([
      '__Host-better-auth.session_token',
      'better-auth.session_token',
    ]);
  });

  it('ignores a leftover secure-prefixed cookie', () => {
    const cookies = new Map([['__Secure-better-auth.session_token', 'old']]);
    expect(sessionCookie.isPresent({ get: (key) => cookies.get(key) })).toBe(
      false,
    );
  });

  it('reports no session when neither cookie is set', () => {
    expect(sessionCookie.isPresent({ get: () => undefined })).toBe(false);
  });
});
