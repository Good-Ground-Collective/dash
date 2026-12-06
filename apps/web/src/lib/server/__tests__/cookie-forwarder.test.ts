import { describe, expect, it } from 'vitest';
import { OriginCookieForwarder } from '#lib/server/cookie-forwarder.ts';

const appOrigin = 'https://web.example.test';

const forwarder = new OriginCookieForwarder({
  apiBaseUrl: 'https://api.example.test',
});

describe('OriginCookieForwarder Mission Control requests', () => {
  it('adds the cookie to requests for Mission Control', () => {
    const request = new Request(
      'https://api.example.test/api/auth/get-session',
    );
    const forwarded = forwarder.forward({
      request,
      appOrigin,
      cookie: 'better-auth.session_token=abc',
    });
    expect(forwarded.headers.get('cookie')).toBe(
      'better-auth.session_token=abc',
    );
  });

  it('forwards only the session cookie', () => {
    const request = new Request(
      'https://api.example.test/api/auth/get-session',
    );
    const forwarded = forwarder.forward({
      request,
      appOrigin,
      cookie: 'dash-mode=dark; better-auth.session_token=abc; other=x',
    });
    expect(forwarded.headers.get('cookie')).toBe(
      'better-auth.session_token=abc',
    );
    expect(forwarded.credentials).toBe('omit');
  });
});

describe('OriginCookieForwarder session cookie names', () => {
  it('forwards the host-prefixed session cookie and drops a leftover secure-prefixed one', () => {
    const request = new Request(
      'https://api.example.test/api/auth/get-session',
    );
    const forwarded = forwarder.forward({
      request,
      appOrigin,
      cookie:
        '__Secure-better-auth.session_token=old; __Host-better-auth.session_token=abc; dash-mode=dark',
    });
    expect(forwarded.headers.get('cookie')).toBe(
      '__Host-better-auth.session_token=abc',
    );
  });

  it('sends no cookie when only a leftover secure-prefixed one is present', () => {
    const request = new Request(
      'https://api.example.test/api/auth/get-session',
    );
    const forwarded = forwarder.forward({
      request,
      appOrigin,
      cookie: '__Secure-better-auth.session_token=old',
    });
    expect(forwarded.headers.get('cookie')).toBeNull();
  });
});

describe('OriginCookieForwarder Mission Control under a path on the app origin', () => {
  const shared = new OriginCookieForwarder({
    apiBaseUrl: `${appOrigin}/mc`,
  });

  it('forwards only the session cookie to the path prefix', () => {
    const request = new Request(`${appOrigin}/mc/api/auth/get-session`);
    const forwarded = shared.forward({
      request,
      appOrigin,
      cookie: 'dash-mode=dark; __Host-better-auth.session_token=abc',
    });
    expect(shared.reachesMissionControl(request)).toBe(true);
    expect(forwarded.headers.get('cookie')).toBe(
      '__Host-better-auth.session_token=abc',
    );
    expect(forwarded.credentials).toBe('omit');
  });

  it('matches the prefix by path segment', () => {
    expect(shared.reachesMissionControl(new Request(`${appOrigin}/mc`))).toBe(
      true,
    );
    expect(shared.reachesMissionControl(new Request(`${appOrigin}/mcx`))).toBe(
      false,
    );
    expect(
      shared.reachesMissionControl(new Request(`${appOrigin}/settings`)),
    ).toBe(false);
  });

  it('leaves the app own routes to SvelteKit', () => {
    const request = new Request(`${appOrigin}/settings`);
    expect(shared.forward({ request, appOrigin, cookie: 'a=b' })).toBe(request);
  });
});

describe('OriginCookieForwarder Mission Control requests without a session', () => {
  it('sends no cookie when the browser has no session cookie', () => {
    const request = new Request(
      'https://api.example.test/api/auth/get-session',
    );
    const forwarded = forwarder.forward({
      request,
      appOrigin,
      cookie: 'dash-mode=dark',
    });
    expect(forwarded.headers.get('cookie')).toBeNull();
    expect(forwarded.credentials).toBe('omit');
  });

  it('keeps SvelteKit from attaching cookies when the browser sent none', () => {
    const request = new Request(
      'https://api.example.test/api/auth/get-session',
    );
    const forwarded = forwarder.forward({ request, appOrigin, cookie: null });
    expect(forwarded.headers.get('cookie')).toBeNull();
    expect(forwarded.credentials).toBe('omit');
  });
});

describe('OriginCookieForwarder other origins', () => {
  it('never sends the cookie to another origin', () => {
    const request = new Request('https://elsewhere.example.test/data');
    const forwarded = forwarder.forward({
      request,
      appOrigin,
      cookie: 'better-auth.session_token=abc',
    });
    expect(forwarded.headers.get('cookie')).toBeNull();
    expect(forwarded.credentials).toBe('omit');
  });

  it('leaves same-origin requests to SvelteKit', () => {
    const request = new Request('https://web.example.test/api/local');
    expect(
      forwarder.forward({ request, appOrigin, cookie: 'dash-mode=dark' }),
    ).toBe(request);
  });
});

describe('OriginCookieForwarder configuration', () => {
  it('refuses an API base URL that is not a URL', () => {
    expect(
      () => new OriginCookieForwarder({ apiBaseUrl: 'not a url' }),
    ).toThrow();
  });
});
