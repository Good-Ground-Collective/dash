import { describe, expect, it } from 'vitest';
import { CookieVisitorContext } from '#lib/server/visitor-context.ts';

class RecordingRender {
  html = '';
  private readonly contentType: string;

  constructor(props: { contentType: string }) {
    this.contentType = props.contentType;
  }

  readonly render = async (
    transformPageChunk: (input: { html: string }) => string,
  ): Promise<Response> => {
    this.html = transformPageChunk({
      html: '<html data-theme="%dash.theme%" data-mode="%dash.mode%">',
    });
    return new Response(this.html, {
      headers: { 'content-type': this.contentType },
    });
  };
}

const lightCharacters = { theme: 'characters', mode: 'light' } as const;

const visitorContext = new CookieVisitorContext({
  apiBaseUrl: 'https://api.example.test',
});

describe('VisitorContext', () => {
  it('renders the mode cookie into the html and records the session cookie', async () => {
    const cookies = new Map([
      ['dash-mode', 'dark'],
      ['better-auth.session_token', 'token'],
    ]);
    const locals: App.Locals = {
      hasSessionCookie: false,
      themePreference: lightCharacters,
    };
    const renderer = new RecordingRender({ contentType: 'text/html' });

    await visitorContext.visit({
      cookies: { get: (name) => cookies.get(name) },
      headers: new Headers(),
      locals,
      render: renderer.render,
    });

    expect(renderer.html).toBe(
      '<html data-theme="characters" data-mode="dark">',
    );
    expect(locals).toEqual({
      hasSessionCookie: true,
      themePreference: { theme: 'characters', mode: 'dark' },
    });
  });

  it('renders the preference the layout settled on, not the request’s', async () => {
    const locals: App.Locals = {
      hasSessionCookie: true,
      themePreference: lightCharacters,
    };
    let html = '';

    await visitorContext.visit({
      cookies: { get: () => undefined },
      headers: new Headers(),
      locals,
      render: async (transformPageChunk) => {
        locals.themePreference = { theme: 'characters', mode: 'dark' };
        html = transformPageChunk({ html: '<html data-mode="%dash.mode%">' });
        return new Response(html, { headers: { 'content-type': 'text/html' } });
      },
    });

    expect(html).toBe('<html data-mode="dark">');
  });
});

describe('VisitorContext client hints', () => {
  it('asks for the colour-scheme client hint on html responses', async () => {
    const response = await visitorContext.visit({
      cookies: { get: () => undefined },
      headers: new Headers({ 'sec-ch-prefers-color-scheme': 'dark' }),
      locals: {
        hasSessionCookie: false,
        themePreference: lightCharacters,
      },
      render: new RecordingRender({ contentType: 'text/html; charset=utf-8' })
        .render,
    });

    expect(response.headers.get('accept-ch')).toBe(
      'sec-ch-prefers-color-scheme',
    );
    expect(response.headers.get('critical-ch')).toBe(
      'sec-ch-prefers-color-scheme',
    );
    expect(response.headers.get('vary')).toContain(
      'sec-ch-prefers-color-scheme',
    );
  });

  it('leaves other responses alone', async () => {
    const response = await visitorContext.visit({
      cookies: { get: () => undefined },
      headers: new Headers(),
      locals: {
        hasSessionCookie: false,
        themePreference: lightCharacters,
      },
      render: new RecordingRender({ contentType: 'application/json' }).render,
    });

    expect(response.headers.get('accept-ch')).toBeNull();
    expect(response.headers.get('critical-ch')).toBeNull();
    expect(response.headers.get('vary')).toBeNull();
  });

  it('refuses an API base URL that is not a URL', () => {
    expect(
      () => new CookieVisitorContext({ apiBaseUrl: 'not a url' }),
    ).toThrow();
  });
});

describe('VisitorContext server-side fetches to Mission Control on the app origin', () => {
  const appOrigin = 'https://web.example.test';

  class Network {
    readonly sent: Request[] = [];
    readonly fetch: typeof globalThis.fetch = async (input) => {
      this.sent.push(new Request(input));
      return new Response(null, { status: 204 });
    };
  }

  it('goes over the network, not through SvelteKit, with the session cookie and Origin', async () => {
    const network = new Network();
    const internal = new Network();
    const context = new CookieVisitorContext({
      apiBaseUrl: `${appOrigin}/mc`,
      network: network.fetch,
    });

    await context.fetchAsVisitor({
      request: new Request(`${appOrigin}/mc/api/auth/sign-out`, {
        method: 'POST',
      }),
      browserCookie: 'dash-mode=dark; __Host-better-auth.session_token=abc',
      appOrigin,
      fetch: internal.fetch,
    });

    expect(internal.sent).toHaveLength(0);
    expect(network.sent).toHaveLength(1);
    expect(network.sent[0]?.headers.get('cookie')).toBe(
      '__Host-better-auth.session_token=abc',
    );
    expect(network.sent[0]?.headers.get('origin')).toBe(appOrigin);
  });

  it('sends Origin on a same-origin read too, and leaves the app own routes to SvelteKit', async () => {
    const network = new Network();
    const internal = new Network();
    const context = new CookieVisitorContext({
      apiBaseUrl: `${appOrigin}/mc`,
      network: network.fetch,
    });

    await context.fetchAsVisitor({
      request: new Request(`${appOrigin}/mc/api/auth/get-session`),
      browserCookie: null,
      appOrigin,
      fetch: internal.fetch,
    });
    await context.fetchAsVisitor({
      request: new Request(`${appOrigin}/settings`),
      browserCookie: null,
      appOrigin,
      fetch: internal.fetch,
    });

    expect(network.sent[0]?.headers.get('origin')).toBe(appOrigin);
    expect(internal.sent.map((request) => request.url)).toEqual([
      `${appOrigin}/settings`,
    ]);
  });
});

describe('VisitorContext Origin on every Mission Control request', () => {
  it.each(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'])(
    'sets the app origin on a cross-origin %s',
    async (method) => {
      const sent: Request[] = [];
      const context = new CookieVisitorContext({
        apiBaseUrl: 'https://api.example.test',
        network: async (input) => {
          sent.push(new Request(input));
          return new Response(null, { status: 204 });
        },
      });

      await context.fetchAsVisitor({
        request: new Request('https://api.example.test/api/x', { method }),
        browserCookie: null,
        appOrigin: 'https://web.example.test',
        fetch: async () => new Response(null),
      });

      expect(sent[0]?.headers.get('origin')).toBe('https://web.example.test');
    },
  );
});

describe('VisitorContext server-side fetches', () => {
  it('sends the visitor cookie to Mission Control only', async () => {
    const sent: Request[] = [];
    const fetch: typeof globalThis.fetch = async (input) => {
      sent.push(new Request(input));
      return new Response(null, { status: 204 });
    };
    const visitorContext = new CookieVisitorContext({
      apiBaseUrl: 'https://api.example.test',
      network: fetch,
    });

    for (const url of [
      'https://api.example.test/api/auth/get-session',
      'https://elsewhere.example.test/data',
    ]) {
      await visitorContext.fetchAsVisitor({
        request: new Request(url),
        browserCookie: 'better-auth.session_token=abc',
        appOrigin: 'https://web.example.test',
        fetch,
      });
    }

    expect(sent.map((request) => request.headers.get('cookie'))).toEqual([
      'better-auth.session_token=abc',
      null,
    ]);
  });
});
