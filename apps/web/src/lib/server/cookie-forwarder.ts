import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { sessionCookie } from '#lib/server/session-cookie.ts';

export const originCookieForwarderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type OriginCookieForwarderProps = z.input<
  typeof originCookieForwarderPropsSchema
>;

/** Decides which server-side requests carry the browser's cookies. */
export interface CookieForwarder {
  forward(props: CookieForwarding): Request;
  /** Whether `request` is addressed to Mission Control, whatever origin it shares with the app. */
  reachesMissionControl(request: Request): boolean;
}

/** A server-side request, the browser's Cookie header, and the origin the app is served from. */
export interface CookieForwarding {
  request: Request;
  cookie: string | null;
  appOrigin: string;
}

/**
 * Sends only the session cookie, and only to Mission Control's address: its origin and path prefix,
 * which in production share the app's host under `/mc`. Every other cross-origin request is marked
 * `credentials: 'omit'`, because SvelteKit's server fetch otherwise re-attaches every browser
 * cookie to hosts under the app's. Other same-origin requests are left to SvelteKit.
 */
export class OriginCookieForwarder implements CookieForwarder {
  private readonly apiOrigin: string;
  private readonly apiPath: string;

  constructor(props: OriginCookieForwarderProps) {
    const base = new URL(
      originCookieForwarderPropsSchema.parse(props).apiBaseUrl,
    );
    this.apiOrigin = base.origin;
    this.apiPath = base.pathname.replace(/\/+$/u, '');
  }

  reachesMissionControl(request: Request): boolean {
    const url = new URL(request.url);
    return (
      url.origin === this.apiOrigin &&
      (url.pathname === this.apiPath ||
        url.pathname.startsWith(`${this.apiPath}/`))
    );
  }

  forward(props: CookieForwarding): Request {
    if (!this.reachesMissionControl(props.request)) {
      const sameOrigin = new URL(props.request.url).origin === props.appOrigin;
      return sameOrigin
        ? props.request
        : new Request(props.request, { credentials: 'omit' });
    }

    const session = (props.cookie ?? '')
      .split(';')
      .map((pair) => pair.trim())
      .filter((pair) => sessionCookie.names.includes(pair.split('=')[0] ?? ''));

    const headers = new Headers(props.request.headers);
    headers.delete('cookie');
    if (session.length > 0) headers.set('cookie', session.join('; '));
    return new Request(props.request, { headers, credentials: 'omit' });
  }
}
