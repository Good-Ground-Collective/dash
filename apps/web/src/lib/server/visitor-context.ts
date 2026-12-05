import type { Cookies } from '@sveltejs/kit';
import type { Handle, HandleFetch } from '@sveltejs/kit/hooks';
import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import {
  type CookieForwarder,
  OriginCookieForwarder,
} from '#lib/server/cookie-forwarder.ts';
import { sessionCookie } from '#lib/server/session-cookie.ts';
import { documentTheme } from '#lib/theme/document-theme.ts';
import { themePreferenceReader } from '#lib/theme/theme-preference-reader.ts';

export const visitorContextPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
  network: z
    .custom<typeof fetch>()
    .optional()
    .describe(
      "Sends requests to Mission Control over the network. Unset, the runtime's own fetch.",
    ),
});

export type VisitorContextProps = z.input<typeof visitorContextPropsSchema>;

/** One incoming request, reduced to what the visitor context reads and writes. */
export interface Visit {
  cookies: Pick<Cookies, 'get'>;
  headers: Headers;
  locals: App.Locals;
  render: (
    transformPageChunk: (input: { html: string }) => string,
  ) => Promise<Response>;
}

/** Works out how each visitor sees Dash, and lets server renders act as them toward Mission Control. */
export interface VisitorContext {
  readonly handle: Handle;
  readonly handleFetch: HandleFetch;
}

/** A server-side request made on the visitor's behalf. */
export interface VisitorFetch {
  request: Request;
  browserCookie: string | null;
  appOrigin: string;
  fetch: typeof fetch;
}

/** Reads the theme and session from request cookies, and forwards them to Mission Control's address. */
export class CookieVisitorContext implements VisitorContext {
  private readonly cookieForwarder: CookieForwarder;
  private readonly network: typeof fetch;

  constructor(props: VisitorContextProps) {
    const parsed = visitorContextPropsSchema.parse(props);
    this.cookieForwarder = new OriginCookieForwarder(parsed);
    this.network =
      parsed.network ?? ((input, init) => globalThis.fetch(input, init));
  }

  readonly handle: Handle = async ({ event, resolve }) =>
    this.visit({
      cookies: event.cookies,
      headers: event.request.headers,
      locals: event.locals,
      render: (transformPageChunk) => resolve(event, { transformPageChunk }),
    });

  readonly handleFetch: HandleFetch = async ({ event, request, fetch }) =>
    this.fetchAsVisitor({
      request,
      browserCookie: event.request.headers.get('cookie'),
      appOrigin: event.url.origin,
      fetch,
    });

  async visit(visit: Visit): Promise<Response> {
    visit.locals.themePreference = themePreferenceReader.read({
      cookies: visit.cookies,
      headers: visit.headers,
    });
    visit.locals.hasSessionCookie = sessionCookie.isPresent({
      get: (name) => visit.cookies.get(name),
    });

    const response = await visit.render(({ html }) =>
      documentTheme.apply({
        html,
        preference: visit.locals.themePreference,
      }),
    );

    if (
      response.headers.get('content-type')?.startsWith('text/html') === true
    ) {
      const hint = themePreferenceReader.clientHint;
      response.headers.set('accept-ch', hint);
      response.headers.set('critical-ch', hint);
      response.headers.append('vary', hint);
    }

    return response;
  }

  /**
   * Mission Control shares the app's origin in production, and SvelteKit's `fetch` answers a
   * same-origin URL from its own routes instead of the network, which would never reach the proxy's
   * `/mc` route. Requests for Mission Control therefore go straight to the network, with the
   * `Origin` header SvelteKit would have added.
   */
  async fetchAsVisitor(props: VisitorFetch): Promise<Response> {
    const request = this.cookieForwarder.forward({
      request: props.request,
      cookie: props.browserCookie,
      appOrigin: props.appOrigin,
    });
    if (!this.cookieForwarder.reachesMissionControl(request)) {
      return props.fetch(request);
    }

    const headers = new Headers(request.headers);
    const readOnly = request.method === 'GET' || request.method === 'HEAD';
    const sameOrigin = new URL(request.url).origin === props.appOrigin;
    if (!headers.has('origin') && !(readOnly && sameOrigin)) {
      headers.set('origin', props.appOrigin);
    }
    return this.network(new Request(request, { headers }));
  }
}
