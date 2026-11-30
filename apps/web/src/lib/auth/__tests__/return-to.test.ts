import { describe, expect, it } from 'vitest';
import { ReturnTo } from '#lib/auth/return-to.ts';

describe('ReturnTo', () => {
  it('keeps a path on this site, query included', () => {
    expect(ReturnTo.parse('/pair?user_code=KXQF7HPM')).toBe(
      '/pair?user_code=KXQF7HPM',
    );
  });

  it.each([
    null,
    '',
    'pair',
    '//evil.example',
    '/\\evil.example',
    'https://evil.example/',
  ])('falls back home for %s', (value) => {
    expect(ReturnTo.parse(value)).toBe('/');
  });

  it('builds a sign-in address that round-trips the path', () => {
    const address = ReturnTo.signInFor('/pair?user_code=KXQF7HPM');

    expect(
      ReturnTo.parse(
        new URL(address, 'http://dash.test').searchParams.get('returnTo'),
      ),
    ).toBe('/pair?user_code=KXQF7HPM');
  });
});
