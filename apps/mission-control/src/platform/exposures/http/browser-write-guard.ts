import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  UnsupportedWriteMediaTypeError,
  UntrustedOriginError,
} from '#src/platform/errors.ts';

/** The HTTP methods that change state. */
export const writeMethods: ReadonlySet<string> = new Set([
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
]);

const deviceBearerPattern = /^Bearer\s+(dash_device_\S+)\s*$/iu;

const browserWriteGuardPropsSchema = z.object({
  origins: z
    .array(z.string())
    .readonly()
    .describe(
      'The web origins allowed to write, as the CORS allowlist has them.',
    ),
});

/**
 * Guards a route that a signed-in browser or a native device writes to, ahead of any CSRF check of its own: the
 * request must come from one of Dash's web origins, compared exactly, and a request that has a
 * body must be JSON. A request with no `Origin` header is refused, since a browser always sends
 * one with a write. A request carrying a `Bearer dash_device_…` header skips the origin check, except under
 * `/api/auth/`: the native client sends no `Origin`, and the route's own `session()` verifies the token.
 */
export class BrowserWriteGuard {
  private readonly origins: readonly string[];

  constructor(props: z.input<typeof browserWriteGuardPropsSchema>) {
    this.origins = browserWriteGuardPropsSchema.parse(props).origins;
  }

  /** A Fastify `onRequest` hook, so it runs before the body is read. Reads and requests to `exceptPaths` pass unchecked, so a route that serves both reads and writes can carry it. A device bearer skips only the origin check. Rejects with `UntrustedOriginError` (403) or `UnsupportedWriteMediaTypeError` (415). */
  hook(props?: {
    exceptPaths?: readonly string[];
  }): (request: FastifyRequest) => Promise<void> {
    const exceptPaths = props?.exceptPaths ?? [];
    return async (request) => {
      if (!writeMethods.has(request.method)) {
        return;
      }
      if (exceptPaths.includes(request.url.split('?', 1)[0] ?? '')) {
        return;
      }

      if (!this.carriesDeviceBearer(request)) {
        const origin = request.headers.origin;
        if (origin === undefined || !this.origins.includes(origin)) {
          throw new UntrustedOriginError();
        }
      }

      if (
        this.hasBody(request) &&
        this.mediaType(request) !== 'application/json'
      ) {
        throw new UnsupportedWriteMediaTypeError();
      }
    };
  }

  private carriesDeviceBearer(request: FastifyRequest): boolean {
    return (
      !this.isAuthPath(request) &&
      deviceBearerPattern.test(request.headers.authorization ?? '')
    );
  }

  /** Decided from the matched route pattern, since Fastify decodes the path when routing and `/api/%61uth/…` reaches an `/api/auth/*` route. Falls back to the decoded URL path when no route matched. */
  private isAuthPath(request: FastifyRequest): boolean {
    const path =
      request.routeOptions.url ??
      this.decodedPath(request.url.split('?', 1)[0] ?? '');
    return path.startsWith('/api/auth/');
  }

  private decodedPath(path: string): string {
    try {
      return decodeURIComponent(path);
    } catch {
      return path;
    }
  }

  private hasBody(request: FastifyRequest): boolean {
    return (
      Number(request.headers['content-length'] ?? 0) > 0 ||
      request.headers['transfer-encoding'] !== undefined
    );
  }

  private mediaType(request: FastifyRequest): string | undefined {
    return (request.headers['content-type'] ?? '')
      .split(';')[0]
      ?.trim()
      .toLowerCase();
  }
}
